# Voice: Axiom Speaks While It Works — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After a spoken message, Axiom lets the user hear that it heard them and what it is doing until the answer is spoken.

**Architecture:** The rules (what to say when) are a pure module with a small runner that keeps the clock, tested in Node like `talk.ts`. The speaker learns to keep Kokoro clips of the fixed lines, to say one as an aside, and to hold an answer until an aside has ended. `App.tsx` only forwards what happens to the runner.

**Tech Stack:** TypeScript, React 18, Node's test runner on the sources. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-23-voice-working-lines-design.md`

## Global Constraints

- Only a spoken message sent while voice replies are on and there is a voice gets lines. A typed turn never does.
- Nothing changes on screen: no new element, class or hint.
- Timings, each one constant: first line 1500 ms after the recording ended, 3000 ms between lines, "still working" 10000 ms after the last line.
- A line that cannot be said is skipped: no error, no ended conversation, no waiting.
- The answer is never cut by a line and never starts over one.
- Whatever stops Axiom's voice (`stop-speech`) cuts a line, so the microphone never opens over one.
- Tests from `frontend/`: `node --import ./tests/resolve.mjs --test --test-timeout=20000 tests/*.test.ts` (512 pass before this plan). Never `--test-force-exit`.

## Review Focus

1. The transcript comes back while "One moment." is being said: the line must finish, not be cut by the message being sent.
2. The answer arrives while a line is being said: the line finishes, then the answer; no line starts after.
3. Voice is pressed while a line is being said: the line is cut before the microphone opens.
4. Kokoro goes down after clips were kept, or was never up: lines are skipped or said by the Mac's own voice, the answer path is untouched.
5. Transcription fails or hears no speech after the "heard" note: no line follows.

Each has its test in the task that owns the code.

---

### Task 1: The rules and their clock

**Files:**
- Create: `frontend/src/lib/voice/lines.ts`
- Modify: `frontend/src/lib/core/presence.ts` (export `ACTIVITY`)
- Test: `frontend/tests/lines.test.ts`

**Interfaces — Produces:**

```ts
export const LINES = { firstMs: 1500, gapMs: 3000, stillMs: 10000 }
export const FIRST_LINES = ['One moment.', 'Let me look.', 'On it.', 'Give me a second.']
export const STILL_LINES = ['Still working.', 'Bear with me.', 'This is taking a little longer.']
export function toolLine(name: string): string | null          // ACTIVITY[name], or null
export const ALL_LINES: readonly string[]                       // every line there is, for keeping clips
export type Wait                                                 // see the file; NO_WAIT is the start
export type LineNews =
  | { type: 'heard' }                       // a recording ended with something to send, to be answered aloud
  | { type: 'tool'; id: string; name: string } | { type: 'tool-over'; id: string }
  | { type: 'asking'; id: string } | { type: 'allowed'; id: string }   // an approval is asked for / answered
  | { type: 'over' }                        // the wait has ended: answered, failed, stopped
type Internal = LineNews | { type: 'spoke' } | { type: 'tick' }
export function advance(wait: Wait, event: Internal, at: number): { wait: Wait; say: string | null; tone: boolean; wakeAt: number | null }
export type LineParts = { say(line: string): Promise<unknown>; tone(): void; now(): number; later(run: () => void, ms: number): () => void }
export function createLines(parts: LineParts): { tell(news: LineNews): void }
```

**Rules of `advance`** (the spec's "The rules", made exact):
- `heard` starts a wait at `at`, with `tone: true`. Everything else is ignored while no wait is on.
- Nothing is said while a line is in the air or an approval waits.
- Until something has been voiced in this wait: a tool with a line is announced at once; otherwise a first line is due at `since + firstMs`.
- After something was voiced (`spoke`, or `allowed`): a tool line is due at `quiet + gapMs`, a still line at `quiet + stillMs`, where `quiet` is when the last line or approval ended.
- A tool is a candidate while it runs, has a line, has not been announced, and its line is not the last one said. The most recently started wins. A tool line beats a general line due at the same moment.
- First lines and still lines each take turns, and the turn is kept from one wait to the next.
- `wakeAt` is the earliest moment a line could come due, or null.
- `createLines` stamps each news with `now()`, plays the tone, says the line and reports `spoke` when `say` settles (only to the wait that asked), and keeps one timer for `wakeAt`.

- [ ] **Step 1:** Write `lines.test.ts`: one test per rule above, plus: three searches in a row are announced once; a tool that came and went inside the gap is not mentioned; an unknown tool gets no line; `over` during a line means its `spoke` starts nothing; a `spoke` from an earlier wait is ignored by a later one; runner tests with a hand-driven clock (`later` collected, `now` set).
- [ ] **Step 2:** Run. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the whole suite. Expected: all pass.
- [ ] **Step 5:** Commit.

### Task 2: The speaker keeps lines, and the "heard" note

**Files:**
- Modify: `frontend/src/lib/voice/tones.ts`, `frontend/src/lib/voice/speaker.ts`, `frontend/src/hooks/useSpeaker.ts`
- Test: `frontend/tests/tones.test.ts`, `frontend/tests/speaker.test.ts`

**Interfaces — Produces:**

```ts
export type Tone = 'rising' | 'falling' | 'heard'     // heard: one note, 587 Hz, TONE.noteMs
// Speaker gains:
prepare(lines: readonly string[], choice: VoiceChoice): void   // Kokoro only: fetches what is not kept yet, one at a time; failures are dropped
line(text: string, choice: VoiceChoice): Promise<'said' | 'skipped' | 'stopped'>   // never rejects
stopAnswer(): void                                             // cuts an answer, leaves a line
// stop() cuts both. say() no longer cuts a line: its first sound waits for the line to end.
// useSpeaker gains: line(text), stopAnswer(); it calls prepare(ALL_LINES) when replies are on and Kokoro is the voice, and again in prime().
```

- `line` is skipped when: an answer is being said or prepared, another line is in the air, the choice is `none`, the speaker is disposed, Kokoro has no kept clip for that text and voice name, or the audio is not running. It never fetches.
- Kept clips are bytes keyed by voice name and text; decoded on first use (from a copy), then the decoded clip is kept.
- The level moves with a line; it falls to 0 at the line's end unless an answer has taken over.
- `useSpeaker.speaking` stays about answers only.

- [ ] **Step 1:** Tests: the heard note's shape; prepare fetches each line once and one at a time; a line plays from the kept clip without a fetch; skipped in each case above; `stop()` cuts a line and `stopAnswer()` does not; an answer asked for during a line is fetched at once but sounds only after the line ends; a line asked for during an answer is skipped; the Mac's own voice says a line with no clip; a failed clip fetch is retried by the next `prepare`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Whole suite passes; type check 0 errors.
- [ ] **Step 5:** Commit.

### Task 3: The page

**Files:**
- Modify: `frontend/src/lib/voice/talk.ts`, `frontend/src/App.tsx`, `README.md`
- Test: `frontend/tests/talk.test.ts`

**Interfaces — Consumes:** `createLines`, `LineNews` (Task 1); `speaker.line`, `speaker.stopAnswer`, `speaker.tone('heard')` (Task 2).

- `talk.ts`: new action `'stop-answer'`. A spoken message sent to be answered aloud returns `['stop-answer']` where it returned `['stop-speech']`; every other rule is unchanged. (Review Focus 1.)
- `App.tsx`:
  - one `createLines` for the page, with `say: speaker.line`, `tone: () => speaker.tone('heard')`, `now: performance.now`, `later: setTimeout`.
  - `onRecorded`, fate `send`, while answers are aloud: `heard`.
  - the news effect: `tool_call` → `tool`, `tool_result` → `tool-over`, `approval_request` → `asking`, `approval_result` → `allowed`; an answer or an error → `over`, before the answer is said.
  - `act`: `stop-answer` → `speaker.stopAnswer()`; `stop-speech`, `hold-words`, `silence-answer`, `falling-tone` → also `over`.
  - an effect on `[transcribing, agent.busy]`: when nothing spoken is being transcribed and no spoken turn runs → `over`. (Review Focus 5.)
- README: the Voice section gains the lines, in the user's terms.

- [ ] **Step 1:** `talk.test.ts`: the new action for a spoken message; typed and unspoken-answer sends still give `stop-speech`. Run: FAIL.
- [ ] **Step 2:** Implement `talk.ts`, then the wiring.
- [ ] **Step 3:** Whole suite passes; type check 0 errors.
- [ ] **Step 4:** Page check in a browser against stand-ins: the five Review Focus cases, a typed turn stays silent, the conversation check from stage 3 still passes.
- [ ] **Step 5:** Commit.
