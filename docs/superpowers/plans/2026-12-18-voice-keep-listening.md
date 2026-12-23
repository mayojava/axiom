# Keep Listening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After Axiom has said its answer, the microphone opens again by itself, so a voice conversation runs hands-free until you end it or it ends by itself.

**Architecture:** Page only. What happens next after each event is decided by one plain function (`decide` in `lib/voice/talk.ts`) with no browser in it; a small hook runs its decisions against the recorder, the agent and the speaker. The recorder's logic moves out of its React hook into a plain module with the browser handed in, so that how a recording ends (sent, kept or dropped) is tested without a browser. The two tones are made with oscillators on the speaker's one audio context.

**Tech Stack:** React 18.3.1, TypeScript (strict), Node's built-in test runner. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-17-voice-conversation-design.md`, section "Stage 3 — Keep listening" (and "Kept as it is", "Privacy and safety").

## Global Constraints

- The microphone is never open while Axiom is speaking. Closed means released: the page lets go of the microphone.
- A click on Stop always sends. Ending never sends and never loses words: a recording in which a voice was heard (or that had no level meter) is transcribed into the message box, unsent; one in which the meter heard no voice is dropped in the page and goes nowhere.
- A window Axiom reopened closes after 8 seconds without a voice (`TALK.silenceMs = 8000`), and ends the conversation if the page stops being visible. A window opened with a click has no such limit and carries on out of sight, as today.
- A falling tone plays when a conversation ends by itself; none when the user ended it. A rising tone plays before the microphone reopens and is over before recording starts. Both are made by the page; no sound files.
- With voice replies off there is no End button and the microphone never reopens; Esc still ends a recording.
- Kept as it is: Stop sends at once; a recording under 0.3 seconds is refused with today's message; recordings stop at 120 seconds; spoken words that cannot be sent go into the message box; the size and position of the message column, the composer and the core.
- The live microphone keeps `--warn`; everything new is in amber or neutral surface colours, from the stylesheet's variables only. The theme tests stay green.
- Pure logic lives in `frontend/src/lib/**` with no React and no DOM. No regex lookbehind. No new npm packages.
- Tests: `(cd frontend && node --import ./tests/resolve.mjs --test --test-timeout=20000 tests/*.test.ts)`. One commit per task; nothing pushed.

## Review Focus

1. The microphone and Axiom's voice at the same moment: a click on Voice landing just as the speech ends, End during the rising tone, an approval line still being said. The microphone must not be open while Axiom speaks, and must not open after End.
2. End or Esc at every moment (listening with a voice heard, listening with none, transcribing, thinking, speaking, during the tone): nothing is sent, the words are kept or dropped as the table says, the microphone is released.
3. Switching away from the page: a reopened window ends the conversation and keeps the words; a clicked window carries on; during speech Axiom finishes and the microphone does not reopen.
4. Quick presses (Voice, End, Voice; Esc while the browser is still handing over the microphone): no microphone is left open and no cancelled recording is sent.
5. Voice replies off: dictation, the buttons and Esc on the panel behave as before this stage, except that Esc ends a recording.

---

### Task 1: The recorder, as a plain module

**Files:**
- Create: `frontend/src/lib/voice/recorder.ts`, `frontend/tests/recorder.test.ts`
- Modify: `frontend/src/hooks/useRecorder.ts` (becomes a thin wrapper), `frontend/src/lib/voice/pause.ts`, `frontend/tests/pause.test.ts`

**Interfaces:**
- Produces, in `pause.ts`:
  - `voiceIn(state: PauseState): boolean`: a voice has been heard, or a sound that lasted is under way (`heard || heldBar > 0`).
  - `nothingSaid(state: PauseState, openedAt: number, at: number, limitMs: number): boolean`: `limitMs` have passed since the window opened and `voiceIn` is false.
- Produces, in `recorder.ts`:
  - `type Fate = 'send' | 'keep'`
  - `type RecorderView = { state: 'idle' | 'recording' | 'processing'; seconds: number; countdown: number | null; sendsOnPause: boolean }`
  - `type RecorderParts = { onView(view: RecorderView): void; onRecorded(wav: Blob, fate: Fate): void; onError(message: string): void; onLevel?(level: number): void; onSilence?(): void }`
  - `type RecorderBrowser = { getStream?: () => Promise<MediaStream>; Recorder?: typeof MediaRecorder; watch: typeof watchLevel; canWatch: boolean; encode(recording: Blob): Promise<Blob>; now(): number; visible(): boolean }`. `encode` gives the 16 kHz WAV and throws today's messages ("Nothing was recorded.", "That was too short. Hold on a moment longer.").
  - `createRecorder(parts, browser?)` returns `{ start(options?: { silenceMs?: number }): Promise<void>; stop(): void; end(): void; cancel(): void; hold(): void; live(): boolean; pending(): boolean; dispose(): void }`.
    - `stop()`: the recording is delivered with fate `'send'`. So is one that the countdown or the 120-second limit ends.
    - `end()`: delivered with fate `'keep'` when it had no level readings or `voiceIn` is true; otherwise dropped. Before the browser has handed over the microphone, the start is called off.
    - `cancel()` and `dispose()`: dropped.
    - `live()`: the microphone is open or being asked for.
    - `hold()`: a recording that has ended to be sent, and has not arrived yet, arrives with fate `'keep'` instead.
    - `pending()`: a recording has ended and has not arrived yet. The view's state is `'processing'` meanwhile.
    - A new recording can start at once after `stop()`, `end()` or `cancel()`: the one before finishes on its own.
    - `silenceMs`: `onSilence` is heard once when `nothingSaid` becomes true, or when that long has passed with no level reading at all. The recorder does not stop itself.
- `useRecorder({ onRecorded(wav, fate), onError, onLevel, onSilence })` returns `{ state, seconds, countdown, sendsOnPause, start, stop, end, cancel, hold, live, pending }`.

- [ ] **Step 1: Tests for `voiceIn` and `nothingSaid`** in `pause.test.ts`: nothing heard and no sound → `nothingSaid` at 8000 ms and not at 7999; a voice heard → never; a sound that has lasted 150 ms and is still going → not yet, and once it falls back it is a voice; a noise that comes on and stays → true once it has become the room.
- [ ] **Step 2: Run them, see them fail, write the two functions, see them pass.**
- [ ] **Step 3: Tests for `createRecorder`** with stand-ins for the stream, `MediaRecorder`, the level watcher and `encode`, and Node's mock timers. Every behaviour of today's hook: start asks for one stream; the three microphone errors and their messages; no `MediaRecorder` → "This browser can’t record audio."; `stop()` delivers `'send'` and releases the tracks; a second `start()` while one is starting or recording does nothing; level readings reach `onLevel`; a pause after a voice counts down 2, 1 and sends; no readings for 2 seconds → `sendsOnPause` false; 120 seconds → sent; too short → its message and state idle. And the new ones:
  - `end()` with a voice heard → `'keep'`; with a meter and no voice → nothing delivered, tracks released, state idle; with no meter → `'keep'`.
  - `cancel()` → nothing delivered.
  - `end()` or `cancel()` while the browser is still handing over the microphone → when it arrives its tracks are stopped and nothing records.
  - `cancel()` then `start()` at once → the new recording keeps its microphone and its level watcher, and the cancelled one is never delivered.
  - `stop()` then `start()` before the first has been delivered → both are delivered, each with its own sound.
  - `new MediaRecorder` or `rec.start()` throwing → the tracks are stopped and "Couldn’t start the microphone." is reported.
  - `silenceMs: 8000`: `onSilence` once at 8 seconds with no voice; never when a voice was heard; at 8 seconds by the clock when there are no readings; not without `silenceMs`.
  - `live()` is true from `start()` until the recording is over, and false after a refused microphone.
- [ ] **Step 4: Run them, see them fail, write `recorder.ts`.** Each recording keeps its own chunks, stream, watcher, timer and fate in one object, so a recording that ends late cannot touch the one that followed it.
- [ ] **Step 5: `useRecorder.ts`** keeps the view in React state and hands the calls through. Disposes on unmount.
- [ ] **Step 6: Suite and type check.** Expected: all pass, 0 errors.
- [ ] **Step 7: Commit.**

### Task 2: The conversation's rules

**Files:**
- Create: `frontend/src/lib/voice/talk.ts`, `frontend/tests/talk.test.ts`

**Interfaces:**
- Produces:
  - `TALK = { silenceMs: 8000 }`
  - `type Talk = { on: boolean; mic: 'clicked' | 'toning' | 'reopened' }`, `NO_TALK = { on: false, mic: 'clicked' }`. `on`: a conversation is under way. `mic`: who opened, or is about to open, the microphone.
  - `type Facts = { recording: boolean; transcribing: boolean; speaking: boolean; visible: boolean; connected: boolean }`
  - `type TalkEvent = { type: 'voice' } | { type: 'end' } | { type: 'sent'; spoken: boolean; aloud: boolean } | { type: 'unsent' } | { type: 'unheard' } | { type: 'said'; outcome: 'finished' | 'stopped' | 'failed' } | { type: 'toned' } | { type: 'failed' } | { type: 'dropped' } | { type: 'silence' } | { type: 'hidden' } | { type: 'left' } | { type: 'muted' }`
  - `type Action = 'stop-speech' | 'open-mic' | 'send-recording' | 'close-mic' | 'hold-words' | 'silence-answer' | 'rising-tone' | 'falling-tone'`
  - `decide(talk: Talk, facts: Facts, event: TalkEvent): { talk: Talk; actions: Action[] }`
  - `voiceBusy(talk: Talk, facts: Facts): boolean`: `talk.on`, or recording, transcribing or speaking.
  - `connectionEvent(was, open)`, described under the rules.

**The rules** (`off` means `NO_TALK`; a row applies when its condition holds, first match wins):

| Event | When | Talk after | Actions, in order |
| --- | --- | --- | --- |
| `voice` | recording | unchanged | `send-recording` |
| `voice` | transcribing | unchanged | none |
| `voice` | otherwise | `mic: 'clicked'` | `stop-speech`, `open-mic` |
| `sent`, spoken and aloud | | `on`, `mic: 'clicked'` | `stop-speech` |
| `sent`, any other | no conversation | unchanged | `stop-speech` |
| `sent`, spoken, not aloud | a conversation was on | off | `stop-speech`, *words*, `falling-tone` |
| `sent`, typed | a conversation was on | off | `stop-speech`, *words* |
| `unsent`, `unheard` | a conversation was on | off | *words*, `falling-tone` |
| `failed` | a conversation was on | off | `stop-speech`, *words*, `falling-tone` |
| `said` failed | on | off | *words*, `falling-tone` |
| `said` finished | on, not recording or transcribing, visible and connected | `mic: 'toning'` | `rising-tone` |
| `said` finished | on, not recording or transcribing, hidden or not connected | off | `falling-tone` |
| `said`, otherwise | | unchanged | none |
| `toned` | on, `mic: 'toning'`, not recording or transcribing, visible and connected | `mic: 'reopened'` | `open-mic` |
| `toned` | on, `mic: 'toning'`, not recording or transcribing, hidden or not connected | off | `falling-tone` |
| `toned`, otherwise | | unchanged | none |
| `dropped` | on, Axiom speaking | unchanged | none (the end of the speech finds the connection gone) |
| `dropped` | on, otherwise | off | *words*, `falling-tone` |
| `silence`, `hidden` | on, recording, `mic: 'reopened'` | off | *words*, `falling-tone` |
| `end` | `voiceBusy` | off | `stop-speech`, *words*, `silence-answer` |
| `muted` | on | off | `stop-speech`, *words*, `silence-answer` |
| `muted` | not on | unchanged | `stop-speech` |
| `left` | | off | `stop-speech`, `silence-answer`, and *words* when a conversation was on |
| anything else | | unchanged | none |

*words* stands for `close-mic` if recording, then `hold-words` if transcribing: whatever ends a conversation, an open microphone is closed and words on their way go into the message box.

`connectionEvent(was: { open: boolean; busy: boolean }, open: boolean): TalkEvent | null` names what a change in the connection means: lost while a turn ran is `failed` (the turn is gone, and no error event says so), lost between turns is `dropped`, anything else is nothing.

- [ ] **Step 1: Write `talk.test.ts`:** one test per row, named for what the person sees; plus walks through whole conversations: the flow in the spec (voice, sent, said finished, toned, silence); each of the eight ways it ends, with a tone for 2, 3, 4, 6, 7 and 8 and none for 1 and 5; End during the tone, then `toned` opens nothing; a click on Voice during the tone opens one clicked window and `toned` opens no second one; `said` finished while a clicked window is open opens nothing; a first recording with replies off is untouched by `muted`; Esc with voice doing nothing is not `voiceBusy`.
- [ ] **Step 2: Run, see it fail, write `talk.ts`, see it pass.**
- [ ] **Step 3: Suite and type check, then commit.**

### Task 3: The two tones

**Files:**
- Create: `frontend/src/lib/voice/tones.ts`, `frontend/tests/tones.test.ts`
- Modify: `frontend/src/lib/voice/speaker.ts`, `frontend/src/hooks/useSpeaker.ts`, `frontend/tests/speaker.test.ts`

**Interfaces:**
- Produces: `type Tone = 'rising' | 'falling'`; `TONE = { noteMs: 80, gain: 0.05, edgeMs: 10, graceMs: 100 }` (`edgeMs`: each note fades in and out, so it does not click; `graceMs`: how long after its time a tone counts as over if the browser never says so); `toneMs(kind): number`; `toneNotes(kind): { hz: number; atMs: number; ms: number }[]` (rising 587 then 880 Hz, falling 587 then 392 Hz); `playTone(context: AudioContext, kind: Tone): Promise<void>`, which resolves when the tone is over and never rejects.
- `Speaker.tone(kind: Tone): Promise<void>`: plays on the speaker's audio context, straight to the output and not through the level reader. With no audio, or audio that is not running, it resolves at once. `useSpeaker` hands it through.

- [ ] **Step 1: Tests:** two notes each, the second higher for rising and lower for falling, 160 ms in all, gain at most 0.05; `playTone` starts and stops one oscillator a note and resolves after 160 ms; `speaker.tone` resolves at once with no audio or a suspended context, plays without touching the analyser, and does not reject when the context throws.
- [ ] **Step 2: Run, fail, implement, pass. Suite and type check. Commit.**

### Task 4: The conversation in the page

**Files:**
- Create: `frontend/src/hooks/useTalk.ts`
- Modify: `frontend/src/App.tsx`, `frontend/src/components/Composer.tsx`, `frontend/src/index.css`, `frontend/src/lib/voice/wording.ts`, `frontend/tests/wording.test.ts`, `frontend/tests/theme.test.ts`, `README.md`

**Interfaces:**
- Consumes: Tasks 1, 2 and 3; stage 2's `useSpeaker`, `replyAloud`.
- `useTalk(facts: () => Facts, act: (action: Action, talk: Talk) => void)` returns `{ talk: Talk; dispatch(event: TalkEvent): void; busy(): boolean }`. `busy()` is `voiceBusy` on the latest talk and facts. `dispatch` runs `decide` on the latest talk and facts and performs the actions in order.

- [ ] **Step 1: Wording, test first.** `END_NAME = 'End'`, `END_LABEL = 'End voice'`, `END_TITLE = 'End voice here. Nothing more is sent: words you have not sent yet go into the message box.'` `voiceHint(sendsOnPause, speaking, state, talking)`: in a conversation "Esc ends the voice conversation"; while recording or transcribing outside one "Esc stops without sending"; while Axiom speaks "Esc stops Axiom speaking"; otherwise as before.
- [ ] **Step 2: `useTalk.ts`.**
- [ ] **Step 3: `App.tsx`.**
  - Facts: `recorder.live()`, transcribing, `speaker.speaking`, `document.visibilityState`, the agent's connection.
  - Actions: `stop-speech` → `speaker.stop()`; `open-mic` → `recorder.start()` with `silenceMs` when `mic` is `'reopened'`; `send-recording` → `recorder.stop()`; `close-mic` → `recorder.end()`; `hold-words` → the words now being transcribed go into the message box; `silence-answer` → the running turn's answer is not said; `rising-tone` → `speaker.tone('rising')`, then `toned`; `falling-tone` → `speaker.tone('falling')`.
  - Events: the voice button → `voice` (after `speaker.prime()`, inside the click); a recording with fate `'send'` is transcribed and sent, then `sent` or `unsent`; with fate `'keep'` its words go into the message box; no words, or a recorder error → today's message and `unheard`; a typed message → `sent`; the answer said → `said` with its outcome, and an answer in a conversation that is not said at all counts as failed; an `error` event → `failed`; the connection leaving `open` → `dropped`; `onSilence` → `silence`; the page hidden → `hidden`; another or a new chat → `left`; the switch turned off → `muted`; Esc → `end` when `voiceBusy`, else the panel closes as today; End → `end`.
- [ ] **Step 4: `Composer.tsx`, `index.css`.** An End button, first in the row of buttons so that nothing moves under the pointer when it appears, while voice is busy and replies are on. On a narrow screen it is its icon alone. The row is no taller in any state at 375, 1024 and 1440 wide.
- [ ] **Step 5: Theme tests** for the new rules; suite and type check.
- [ ] **Step 6: Check the page in a browser** against the stand-in backend: the whole loop twice round; the rising tone is over before the microphone is asked for, and the microphone opens within half a second of the speech ending; 8 seconds of quiet in a reopened window closes it with a falling tone and nothing is transcribed; a clicked window has no such limit; End and Esc at each moment; the page hidden in a reopened window, in a clicked one and during speech; a typed message, another chat and the switch end it without a tone; with replies off there is no End button and nothing reopens; stage 1's pause check and stage 2's talk-back check still pass.
- [ ] **Step 7: README**: the Voice section says how a conversation runs and how it ends.
- [ ] **Step 8: Commit.**

## Known limits, accepted for this stage

1. A television or another person talking is a voice: in a conversation it would be sent and answered. Esc ends it.
2. What counts as "not visible" is what the browser reports; a window that is only covered may still count as visible.
3. With the Mac's own voice the microphone reopens only when the browser reports the end of the speech; if it never does, the conversation ends after the wait stage 2 set.
4. The tones need the audio that the click on Voice started. If the browser has not let it start, there are no tones and everything else works.
5. Timings, the tones and the voice itself are for the user to judge by ear on laptop A.

## Calls made in this plan

1. The recorder's logic moves into a plain module so that how a recording ends can be tested; the hook keeps its shape for the page.
2. A sound that has lasted but not yet stopped counts as a voice for keeping words and for the 8-second limit, so that someone in mid-sentence is neither cut off nor loses what they said.
3. Without a level meter, a reopened window closes after 8 seconds by the clock and its words go into the message box, since without a meter every recording counts as having a voice in it.
4. If the connection drops while Axiom is speaking, it finishes; the conversation ends when the microphone would reopen and the connection is still gone.
5. The rising tone is two notes of 80 ms (587 then 880 Hz), the falling one 587 then 392 Hz, both quiet.
6. End is a small button at the front of the row of buttons, text and icon on a wide screen, icon alone on a narrow one. In front, because a button that appeared between the others would move the Stop button from under the pointer.
7. A connection lost while a turn runs counts as a failed turn: the backend sends no error for it, and the turn will never answer.
8. A dropped connection ends the conversation at once, except while Axiom is speaking, when it is judged as the speech ends.
9. Whatever ends a conversation closes an open microphone and puts words on their way into the message box, so that no ending leaves the microphone open or sends words after it.
