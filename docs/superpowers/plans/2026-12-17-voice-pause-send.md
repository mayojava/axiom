# Send When I Pause (Voice, Stage 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A voice message sends itself when you stop talking: two seconds of quiet, a two-second countdown on the Voice button, then the recording is sent exactly as if Stop had been clicked.

**Architecture:** A small pure detector (`lib/voice/pause.ts`) is fed every microphone reading and answers one question: how many whole seconds until this recording should send itself, if any. The level meter hands it each reading's own loudness; `useRecorder` feeds it, shows its answer, and stops the recording when the answer reaches zero. Everything the page says about voice comes from one pure module (`lib/voice/wording.ts`), so the button, the placeholder, the hint and the status line cannot disagree.

**Tech Stack:** React 18.3.1, TypeScript, Web Audio (already used by the meter), MediaRecorder, Node's built-in test runner on the TypeScript sources. No new package.

**Spec:** `docs/superpowers/specs/2026-12-17-voice-conversation-design.md`. This plan builds its "Stage 1 — Send when I pause" section only. Stage 2 (talk back) and stage 3 (keep listening) get their own plans, each written against the code the stage before it leaves.

## Global Constraints

- Page only. Nothing under `backend/` or `servers/` changes. No new npm package. No change to `frontend/src/index.css`.
- The settings are the design's starting values: quiet before the countdown **2.0 s**, countdown **2.0 s**, voice must last **0.15 s**, voice is above **background + 0.14, and never below 0.22**. They live in one object, `PAUSE`, with times in milliseconds, and the tests read them from there, so tuning one is a one-line change. No test states a setting's value.
- Until a voice has been heard once, nothing counts down. Sound during the quiet or the countdown cancels it and the recording carries on.
- Stop sends at once, whatever the detector has or has not heard. A recording under 0.3 seconds is refused with today's message. Recordings stop at 120 seconds.
- While the page is not visible (`document.visibilityState` is not `'visible'`), nothing counts down and nothing sends itself. A recording carries on until Stop or the limit.
- Without level readings (no Web Audio), nothing counts down and the old wording stays.
- New wording, exactly: the hint ends `Voice sends when you pause`; the placeholder while recording is `Listening… I’ll send when you pause.`; the line under "Listening" is `I’ll send when you pause.`, or `Sending in 2… speak to keep going.` during the countdown; the button reads `Sending in 2…`, then `Sending in 1…`. The apostrophe is ’ (U+2019) and the ellipsis is … (U+2026), as in the app's existing strings.
- The chat area does not give way: the composer, its row of buttons and the message column keep their size and position. No new control.
- Pure logic lives under `frontend/src/lib`, with no React and no DOM. The tests run the TypeScript sources through Node's type stripping, so anything imported only as a type uses `import type`, and enums and parameter properties are out.
- Whole suite: `npm --prefix frontend test` (168 pass before this plan). One file: `(cd frontend && node --import ./tests/resolve.mjs --test tests/<name>.test.ts)`.
- Type check: `frontend/node_modules` is not installed on this Mac, so the project's own `tsc` cannot run here. Check `frontend/` with a TypeScript compiler already on this Mac, as the two earlier plans did (0 errors in 40 files before this plan). The project's own `npm --prefix frontend run build` is the user's to run on laptop A.
- The work happens on a branch `voice-pause-send` cut from `master`, in the main checkout (the scratch page of Task 4 reads the main checkout). One commit per task, on that branch only, in this repository's style: a plain sentence. Nothing is pushed or merged. If the user has not said yes to commits, skip the commit steps and leave the work in the working tree.

## Review Focus

1. A second recording begins with the first one's "voice heard" still set, so the silence before you speak counts down and an empty message is sent. Expected: every recording starts having heard nothing. Pinned in Task 4 (the detector's memory is a variable of `start()` itself; page check line 7).
2. You start talking the instant the microphone opens, so no quiet room is heard first. Expected: a message longer than a second is still heard and its pause found; a sound that was simply on when the microphone opened, and then stops, is never taken for a voice. Pinned in Task 1.
3. The page stalls, or its timers are slowed while it still counts as visible (a covered window in some browsers, a laptop waking). Expected: time nobody measured is never counted as quiet, and nothing is sent on stale readings. Pinned in Task 1.
4. Web Audio exists but the meter never gets a reading (a browser that leaves its audio context suspended). Expected: no countdown, recording until Stop as today, and the page stops promising to send on a pause once two seconds have passed without a reading. Pinned in Task 2 (the meter reports nothing until the context runs) and Task 4 (page check line 12).
5. Stop is clicked, or the 120-second limit arrives, while the countdown is on its last tick. Expected: one recording, sent once, no error from stopping twice. Pinned in Task 4 (page check line 10).

## File Structure

| File | What it is responsible for |
| --- | --- |
| Create `frontend/src/lib/voice/pause.ts` | The pause detector: readings in, "seconds left before sending" out. The settings. |
| Create `frontend/tests/pause.test.ts` | Its behaviour: quiet room, noisy room, a pause that resumes, a click, silence from the start, a hidden page, stalled readings. |
| Modify `frontend/src/lib/core/meter.ts` | Also reports each reading's own loudness; reports nothing while the audio context is not running; says whether the level can be watched here. |
| Modify `frontend/tests/meter.test.ts` | Four tests for the above; the ten existing ones unchanged. |
| Create `frontend/src/lib/voice/wording.ts` | What the page says about voice: button, hint, placeholder, the line under "Listening". |
| Create `frontend/tests/wording.test.ts` | The exact strings. |
| Modify `frontend/src/lib/core/presence.ts` | The "Listening" status takes its line from the wording module. |
| Modify `frontend/tests/presence.test.ts` | Two tests for the new line; the fifty existing ones unchanged. |
| Modify `frontend/src/hooks/useRecorder.ts` | Feeds the detector, exposes `countdown` and `sendsOnPause`, stops the recording when the countdown runs out. |
| Modify `frontend/src/components/Composer.tsx` | Button label, placeholder and hint from the wording module. |
| Modify `frontend/src/App.tsx` | Hands the recorder's two new values to the status and the composer. |

`lib/voice/` is new: stages 2 and 3 add what Axiom says aloud and the conversation's rules there.

**Before Task 1:** cut the branch. The design and this plan are untracked; if commits are agreed, commit the two files first: `Add the voice conversation design and the stage 1 plan`.

---

### Task 1: The pause detector

**Files:**
- Create: `frontend/src/lib/voice/pause.ts`
- Test: `frontend/tests/pause.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (all exported from `frontend/src/lib/voice/pause.ts`):
  - `const PAUSE = { quietMs: 2000, countdownMs: 2000, holdMs: 150, margin: 0.14, floor: 0.22, windowMs: 3000, share: 0.1, settleMs: 150, gapMs: 500 }`. The first five are the design's table. The last four are how the room is judged, which the design leaves to the builder. (The table's fifth row, the 8-second wait for a first word, joins this object in stage 3.)
  - `type PauseState`: what the detector remembers between readings. Nothing outside `pause.ts` reads its fields.
  - `const NOTHING_HEARD: PauseState`: the state every recording starts with.
  - `hear(state: PauseState, loudness: number, at: number, visible?: boolean): PauseState`: one reading. `loudness` is 0 to 1, `at` is when it was taken, in milliseconds on any clock that only goes forward, `visible` (default `true`) is whether the page was visible. Returns the new state and never changes the one passed in.
  - `secondsLeft(state: PauseState): number | null`: `null` means no countdown; `2`, then `1`, are the whole seconds to show; `0` means send now.

- [ ] **Step 1: Write the failing tests** in `frontend/tests/pause.test.ts`

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hear, NOTHING_HEARD, PAUSE, secondsLeft, type PauseState } from '../src/lib/voice/pause'

const TICK = 50 // ms between readings, as the meter takes them
const QUIET = 0.04 // a quiet room
const VOICE = 0.7 // speech at a laptop microphone
const NOISE = 0.35 // a fan beside the laptop
const FROM = Math.ceil(PAUSE.countdownMs / 1000) // the first number the countdown shows

/** A recording in progress: give it stretches of sound, then ask what the button would count. */
function recording() {
  let state: PauseState = NOTHING_HEARD
  let at = 1000
  let counted = false
  const take = (level: number, visible: boolean) => {
    state = hear(state, level, at, visible)
    if (secondsLeft(state) !== null) counted = true
  }
  const self = {
    /** `ms` of readings at one level, a tick apart. */
    hears(level: number | ((index: number) => number), ms: number, visible = true) {
      for (let index = 0; index < ms / TICK; index++) {
        at += TICK
        take(typeof level === 'number' ? level : level(index), visible)
      }
      return self
    },
    /** Nothing arrives for `ms`, as when the page stalls. */
    stalls(ms: number) {
      at += ms
      return self
    },
    left: () => secondsLeft(state),
    /** Whether a countdown has shown at any reading so far. */
    counted: () => counted,
  }
  return self
}

const hum = (index: number) => NOISE + (index % 2 ? 0.02 : -0.02) // steady noise is never perfectly steady
const spoken = () => recording().hears(QUIET, 1000).hears(VOICE, 1000)

test('nothing counts down before the first reading', () => {
  assert.equal(secondsLeft(NOTHING_HEARD), null)
})

test('silence from the start never counts down', () => {
  assert.equal(recording().hears(QUIET, 30_000).counted(), false)
})

test('quiet after a voice starts the countdown', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs - TICK)
  assert.equal(r.left(), null)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('the countdown shows whole seconds and then runs out', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs + PAUSE.countdownMs - 1000 - TICK)
  assert.equal(r.left(), 2)
  assert.equal(r.hears(QUIET, TICK).left(), 1)
  assert.equal(r.hears(QUIET, 1000 - TICK).left(), 1)
  assert.equal(r.hears(QUIET, TICK).left(), 0)
  assert.equal(r.hears(QUIET, 5000).left(), 0)
})

test('a pause that resumes starts the quiet again', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs - 500).hears(VOICE, 500).hears(QUIET, PAUSE.quietMs - TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('speaking during the countdown cancels it at once', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs + 500)
  assert.equal(r.left(), FROM)
  assert.equal(r.hears(VOICE, TICK).left(), null)
})

test('a sound in the last moment of the countdown stops it sending', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs + PAUSE.countdownMs - TICK).hears(VOICE, TICK)
  assert.equal(r.left(), null)
  assert.equal(r.hears(QUIET, PAUSE.quietMs - TICK).left(), null)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('a click is not a voice', () => {
  const r = recording().hears(QUIET, 1000).hears(0.9, PAUSE.holdMs).hears(QUIET, 30_000)
  assert.equal(r.counted(), false)
})

test('a sound that lasts is a voice', () => {
  const r = recording().hears(QUIET, 1000).hears(0.9, PAUSE.holdMs + TICK).hears(QUIET, PAUSE.quietMs)
  assert.equal(r.left(), FROM)
})

test('a click during the quiet starts the quiet again', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs - 500).hears(0.9, TICK).hears(QUIET, PAUSE.quietMs - TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('steady room noise is not a voice', () => {
  assert.equal(recording().hears(hum, 60_000).counted(), false)
})

test('a sound too faint to be speech is never a voice', () => {
  const faint = PAUSE.floor - 0.01 // well above this quiet room, and still under the floor
  assert.ok(faint > QUIET + PAUSE.margin)
  assert.equal(recording().hears(QUIET, 1000).hears(faint, 3000).hears(QUIET, 30_000).counted(), false)
})

test('a room whose noise swells a little is still only a room', () => {
  const swell = (index: number) => 0.3 + (Math.floor(index / 20) % 4 === 3 ? PAUSE.margin - 0.04 : 0) // three seconds low, one second higher
  assert.equal(recording().hears(swell, 60_000).counted(), false)
})

test('a pause is found in a noisy room', () => {
  const r = recording().hears(hum, 2000).hears(0.75, 2000).hears(hum, PAUSE.quietMs - TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(hum, TICK).left(), FROM)
})

test('a noise that starts and stays becomes the room', () => {
  const r = spoken().hears(QUIET, 500).hears(hum, PAUSE.windowMs)
  assert.equal(r.counted(), false, 'the noise was taken for quiet while the room was still known to be quieter')
  assert.equal(r.hears(hum, PAUSE.quietMs + 2 * TICK).left(), FROM)
})

test('one odd low reading does not set the room', () => {
  assert.equal(recording().hears(hum, 1000).hears(0, TICK).hears(hum, 30_000).counted(), false)
})

test('a sound that was already on when the microphone opened is not a voice', () => {
  assert.equal(recording().hears(0.6, 5000).hears(QUIET, 30_000).counted(), false)
})

test('talk already under way when the microphone opens is heard once the room is', () => {
  const r = recording().hears(VOICE, 400).hears(QUIET, 200).hears(VOICE, 1000).hears(QUIET, PAUSE.quietMs - TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('the first readings after the microphone opens are left out', () => {
  const r = recording().hears(0, PAUSE.settleMs - TICK).hears(hum, 60_000)
  assert.equal(r.counted(), false)
})

test('readings taken while the page is hidden are ignored', () => {
  const r = spoken().hears(QUIET, 1000).hears(QUIET, 10_000, false)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(VOICE, 1000, false).hears(QUIET, 10_000, false).counted(), false)
})

test('back in view, the quiet starts again', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs + 500).hears(QUIET, 1000, false)
  assert.equal(r.left(), null)
  assert.equal(r.hears(QUIET, PAUSE.quietMs).left(), null)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('a voice heard only while the page was hidden does not count', () => {
  const r = recording().hears(QUIET, 1000).hears(VOICE, 2000, false).hears(QUIET, 30_000)
  assert.equal(r.counted(), false)
})

test('a stall in the readings is not counted as quiet', () => {
  const r = spoken().hears(QUIET, PAUSE.quietMs - 500).stalls(60_000).hears(QUIET, TICK)
  assert.equal(r.left(), null)
  assert.equal(r.hears(QUIET, PAUSE.quietMs - TICK).left(), null)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('readings a second apart never count down', () => {
  const r = spoken()
  for (let second = 0; second < 30; second++) r.stalls(1000 - TICK).hears(QUIET, TICK)
  assert.equal(r.counted(), false)
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `(cd frontend && node --import ./tests/resolve.mjs --test tests/pause.test.ts)`
Expected: FAIL, `Cannot find module` for `src/lib/voice/pause`.

- [ ] **Step 3: Implement `PAUSE`, `PauseState`, `NOTHING_HEARD`, `hear` and `secondsLeft`** in `frontend/src/lib/voice/pause.ts`, with the house header comment ("No React and no DOM in here, so it can be tested with plain Node").

The rules of `hear`, in the order they apply:

1. A reading with `visible` false is not counted, and it breaks the stream of readings. Whether a voice has been heard is kept.
2. A reading starts a new stream when it is the first, the first after a hidden one, or more than `gapMs` after the one before. That reading is not judged. The quiet is measured from it, and the room is learnt afresh.
3. A reading less than `settleMs` after the start of its stream is not judged and does not count toward the room.
4. Every other reading joins the readings of the last `windowMs` (one stays while it is at most `windowMs` old). The room's level is the one at index `Math.floor(PAUSE.share * (count - 1))` of those readings' levels sorted upwards.
5. The reading is a sound when its level is above `Math.max(PAUSE.floor, room + PAUSE.margin)`.
6. Sounds that have followed one another without a break for `holdMs`, measured from the first of them to the latest, are a sound that has held. A voice has been heard, for the rest of the recording, once the level then falls back to, or under, the level that run's first sound had to be above. The fall may come after the run is over, and after a break in the stream, but what held is forgotten once the quiet has run for `quietMs`. (Changed after the whole-branch review: see call 8. As first built, a voice had been heard as soon as a run had lasted `holdMs`.)
7. The quiet is measured from the latest sound, whether or not it lasted `holdMs`.

`secondsLeft` is `null` until a voice has been heard, while the stream is broken, and while the quiet (the latest reading's time less the start of the quiet) is shorter than `quietMs`. From then on it is `Math.ceil((PAUSE.quietMs + PAUSE.countdownMs - quiet) / 1000)`, and never less than 0.

- [ ] **Step 4: Run it to see it pass**

Run: `(cd frontend && node --import ./tests/resolve.mjs --test tests/pause.test.ts)`
Expected: 24 pass, 0 fail.

- [ ] **Step 5: Run the whole suite and the type check.** Expected: 192 pass, 0 fail; 0 type errors.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/voice/pause.ts frontend/tests/pause.test.ts
git commit -m "Add the pause detector: quiet after a voice counts down to sending"
```

---

### Task 2: The meter reports what the detector needs

The level the core moves to is eased, and it falls slowly (0.25 s), so after a single click it stays up for about a third of a second: on that level, "a sound must last 0.15 s" would let every click through. The detector therefore hears each reading's own loudness, which the meter already computes and throws away. And a suspended audio context returns silence, which would look like a working meter in a quiet room, so the meter stops reporting readings it did not take.

**Files:**
- Modify: `frontend/src/lib/core/meter.ts`
- Test: `frontend/tests/meter.test.ts`

**Interfaces:**
- Consumes: `loudness(samples)` and `follow(previous, next, dt)` from `frontend/src/lib/core/level.ts`, as today.
- Produces (exported from `frontend/src/lib/core/meter.ts`):
  - `watchLevel(stream: MediaStream, onLevel: (level: number, loudness: number) => void): () => void`. `level` is the eased level, as today. `loudness` is that one reading's own loudness, before easing. The closing report is `(0, 0)`. Nothing is reported while the audio context's `state` is not `'running'`. Everything else is as today: it never throws, and it reports nothing when Web Audio is missing or refuses.
  - `canWatchLevel(): boolean`: whether this browser has `AudioContext` or `webkitAudioContext`.

- [ ] **Step 1: Write the failing tests** in `frontend/tests/meter.test.ts`

Import `canWatchLevel` beside `watchLevel`. Let the stand-in audio context be suspended, and let a test wake it:

```ts
type Audio = { opened: number; closed: number; connected: number; disconnected: number; state: 'running' | 'suspended' }

function standInAudio(decibels: number, fault: 'none' | 'refuses' | 'no source' | 'no reading' | 'suspended' = 'none'): Audio {
  const counts: Audio = { opened: 0, closed: 0, connected: 0, disconnected: 0, state: fault === 'suspended' ? 'suspended' : 'running' }
  // …as it is, except that FakeAudioContext's `state = 'running'` becomes:
  //   get state() {
  //     return counts.state
  //   }
}
```

Add at the end of the file:

```ts
test('reports how loud each reading was, beside the eased level', () => {
  audio = standInAudio(-32) // half loudness
  const heard: [number, number][] = []
  watchLevel(stream, (level, loudness) => heard.push([level, loudness]))
  timers.tick(3)
  assert.equal(heard.length, 3)
  for (const [level, loudness] of heard) {
    assert.ok(Math.abs(loudness - 0.5) < 1e-6, `the loudness was ${loudness}`)
    assert.ok(level > 0 && level < loudness, `the eased level ${level} had already caught up`)
  }
})

test('stopping reports zero for the loudness too', () => {
  const heard: [number, number][] = []
  const stop = watchLevel(stream, (level, loudness) => heard.push([level, loudness]))
  timers.tick(2)
  stop()
  assert.deepEqual(heard.at(-1), [0, 0])
})

test('reports nothing until the audio context is running', () => {
  audio = standInAudio(-12, 'suspended')
  const levels: number[] = []
  watchLevel(stream, (level) => levels.push(level))
  timers.tick(10)
  assert.deepEqual(levels, [])
  audio.state = 'running'
  timers.tick(2)
  assert.equal(levels.length, 2)
})

test('says whether the level can be watched here', () => {
  assert.equal(canWatchLevel(), true)
  delete (globalThis as Record<string, unknown>).AudioContext
  assert.equal(canWatchLevel(), false)
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `(cd frontend && node --import ./tests/resolve.mjs --test tests/meter.test.ts)`
Expected: FAIL, the file does not load: `does not provide an export named 'canWatchLevel'`.

- [ ] **Step 3: Change `watchLevel` and add `canWatchLevel`** in `frontend/src/lib/core/meter.ts`. One private helper finds the audio context class for both. In the interval, return before reading when the context is not running; keep the reading's `loudness(samples)` and report it beside the eased level. Rewrite the file's opening comment: the readings are no longer only decoration, because a pause is heard through them; without Web Audio the recording carries on, the core does not react and a pause does not send.

- [ ] **Step 4: Run it to see it pass**

Run: `(cd frontend && node --import ./tests/resolve.mjs --test tests/meter.test.ts)`
Expected: 14 pass, 0 fail (the ten existing tests unchanged).

- [ ] **Step 5: Run the whole suite and the type check.** Expected: 196 pass, 0 fail; 0 type errors (`useRecorder.ts` still passes a one-argument listener, which is allowed).

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/core/meter.ts frontend/tests/meter.test.ts
git commit -m "Report each reading's own loudness from the level meter"
```

---

### Task 3: The words

**Files:**
- Create: `frontend/src/lib/voice/wording.ts`
- Test: `frontend/tests/wording.test.ts`
- Modify: `frontend/src/lib/core/presence.ts` (the `PresenceInput` type, the parameters of `describePresence`, and its `voice === 'recording'` line)
- Test: `frontend/tests/presence.test.ts`

**Interfaces:**
- Consumes: `clock(seconds: number): string` from `frontend/src/lib/format.ts` (7 → `"0:07"`); `type VoiceState = 'idle' | 'recording' | 'processing' | 'transcribing'` from `frontend/src/lib/core/presence.ts`, imported with `import type`.
- Produces (exported from `frontend/src/lib/voice/wording.ts`):
  - `voiceLabel(state: VoiceState, seconds: number, countdown: number | null): string`: what the voice button reads.
  - `voiceHint(sendsOnPause: boolean): string`: the end of the hint under the composer.
  - `listeningPlaceholder(sendsOnPause: boolean): string`: the composer's placeholder while recording.
  - `listeningDetail(sendsOnPause: boolean, countdown: number | null): string`: the line under the "Listening" status.
- Produces (in `frontend/src/lib/core/presence.ts`): `PresenceInput` gains `countdown?: number | null` (default `null`) and `sendsOnPause?: boolean` (default `false`). Only the "Listening" line uses them.

`sendsOnPause` means the same thing everywhere in this plan: the recorder is getting level readings, so a pause will send the recording. `countdown` is what `secondsLeft` gave, and is `null` when nothing is counting down.

- [ ] **Step 1: Write the failing tests**

`frontend/tests/wording.test.ts`:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listeningDetail, listeningPlaceholder, voiceHint, voiceLabel } from '../src/lib/voice/wording'

test('the voice button reads Voice, then Stop with the time, then Transcribing', () => {
  assert.equal(voiceLabel('idle', 0, null), 'Voice')
  assert.equal(voiceLabel('recording', 7, null), 'Stop · 0:07')
  assert.equal(voiceLabel('processing', 7, null), 'Transcribing…')
  assert.equal(voiceLabel('transcribing', 7, null), 'Transcribing…')
})

test('the voice button counts down while a pause is about to send', () => {
  assert.equal(voiceLabel('recording', 9, 2), 'Sending in 2…')
  assert.equal(voiceLabel('recording', 10, 1), 'Sending in 1…')
})

test('a countdown never shows once the recording has stopped', () => {
  assert.equal(voiceLabel('processing', 10, 1), 'Transcribing…')
  assert.equal(voiceLabel('idle', 0, 1), 'Voice')
})

test('the hint says how a voice message gets sent', () => {
  assert.equal(voiceHint(true), 'Voice sends when you pause')
  assert.equal(voiceHint(false), 'Voice records until you click Stop')
})

test('the placeholder while recording says the same', () => {
  assert.equal(listeningPlaceholder(true), 'Listening… I’ll send when you pause.')
  assert.equal(listeningPlaceholder(false), 'Listening… click Stop when you’re done.')
})

test('the line under Listening says the same, and counts down', () => {
  assert.equal(listeningDetail(true, null), 'I’ll send when you pause.')
  assert.equal(listeningDetail(true, 2), 'Sending in 2… speak to keep going.')
  assert.equal(listeningDetail(true, 1), 'Sending in 1… speak to keep going.')
  assert.equal(listeningDetail(false, null), 'Click Stop when you’re done.')
})
```

Add to `frontend/tests/presence.test.ts`, after 'says it is transcribing once the recording stops' (the existing test that expects `'Click Stop when you’re done.'` stays as it is: it is the wording without level readings):

```ts
test('says it will send when you pause, when the recorder can hear one', () => {
  assert.deepEqual(copy({ ...ready, voice: 'recording', sendsOnPause: true }), ['listening', 'Listening', 'I’ll send when you pause.'])
})

test('counts down under Listening, and nowhere else', () => {
  assert.deepEqual(copy({ ...ready, voice: 'recording', sendsOnPause: true, countdown: 2 }), ['listening', 'Listening', 'Sending in 2… speak to keep going.'])
  assert.deepEqual(copy({ ...ready, voice: 'transcribing', sendsOnPause: true, countdown: 1 }), ['thinking', 'Transcribing', 'Turning your voice into text.'])
  assert.deepEqual(copy({ ...ready, sendsOnPause: true, countdown: 1 }), ['idle', 'Intelligence ready', 'Ready for your next move.'])
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `(cd frontend && node --import ./tests/resolve.mjs --test tests/wording.test.ts tests/presence.test.ts)`
Expected: `wording.test.ts` FAILS with `Cannot find module`; in `presence.test.ts` the two new tests FAIL (the line still reads `Click Stop when you’re done.`) and the fifty existing ones pass.

- [ ] **Step 3: Implement the four functions** in `frontend/src/lib/voice/wording.ts`, with the house header comment. `voiceLabel` shows a countdown only while `state` is `'recording'`. `listeningDetail` shows a countdown whenever there is one.

- [ ] **Step 4: Use `listeningDetail(sendsOnPause, countdown)` for the "Listening" line** in `describePresence`, with the two new optional inputs.

- [ ] **Step 5: Run them to see them pass**

Run: `(cd frontend && node --import ./tests/resolve.mjs --test tests/wording.test.ts tests/presence.test.ts)`
Expected: 58 pass, 0 fail.

- [ ] **Step 6: Run the whole suite and the type check.** Expected: 204 pass, 0 fail; 0 type errors.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/lib/voice/wording.ts frontend/tests/wording.test.ts frontend/src/lib/core/presence.ts frontend/tests/presence.test.ts
git commit -m "Word the voice button, hint and status for sending on a pause"
```

---

### Task 4: The recorder sends on a pause, and the page shows it

The hook and the components have no tests in Node: this repository tests its components in a scratch page outside the repository, which compiles `frontend/src` as it is and runs the real components on React 18.3.1 against a stand-in backend and a stand-in microphone (a tone a check can turn on and off). The check below is this task's failing test. If the scratch page is gone, rebuild it as Task 6 of `docs/superpowers/plans/2026-12-16-orb-core.md` describes, with the stand-in microphone.

The check was tried once while this plan was written, against a throwaway wiring made from the steps below: lines 1 to 10 and 13 passed at 1024×768 and at 375×812, and lines 11 and 12 passed at the first size. So when a line fails, suspect the code before the line. A first version of the check is still in the scratch harness (`pause-check.js`, with the page flags `?noaudio` and `?suspended` in `boot.js`); if the harness is gone, the lines below are all of it.

Three things the check needs, or it fails for reasons that are not the code's: one real click on the page before it starts (a browser will not start audio without one); the Browser pane showing, because a page in the background has its timers slowed and readings a second apart never count down; and `document.visibilityState` set by the check itself throughout (`visible`, except where a line says hidden).

**Files:**
- Modify: `frontend/src/hooks/useRecorder.ts`
- Modify: `frontend/src/components/Composer.tsx`
- Modify: `frontend/src/App.tsx` (the `describePresence({…})` call and the `voice={{…}}` prop of `<Composer>`)
- Check: "Pause", added to the scratch page's checks beside "Recording" (not in the repository)

**Interfaces:**
- Consumes:
  - Task 1: `hear`, `secondsLeft`, `NOTHING_HEARD`, `PAUSE.quietMs` from `frontend/src/lib/voice/pause.ts`.
  - Task 2: `watchLevel` with its `(level, loudness)` listener, and `canWatchLevel`, from `frontend/src/lib/core/meter.ts`.
  - Task 3: `voiceLabel`, `voiceHint`, `listeningPlaceholder` from `frontend/src/lib/voice/wording.ts`; `countdown` and `sendsOnPause` on `PresenceInput`.
- Produces:
  - `useRecorder(…)` returns `{ state, seconds, countdown, sendsOnPause, start, stop, cancel }`. `countdown: number | null` is 2, then 1, while a pause is about to send the recording, and `null` otherwise. `sendsOnPause: boolean` starts as `canWatchLevel()`, turns false when a recording has had no reading by `PAUSE.quietMs` (before that, no pause could have been heard anyway), and turns true again with the next reading.
  - `VoiceProps` in `Composer.tsx` gains `countdown: number | null` and `sendsOnPause: boolean`.

- [ ] **Step 1: Write the page check "Pause".** It drives the stand-in microphone and returns pass or fail per line. "The button" is `.voice-control`, "the hint" is `.composer-hint`, "the status line" is `.presence-copy p`. It starts with a conversation on screen (one typed message, answered), so there is a message column to measure.

  With the stand-in microphone silent from the start, click Voice:
  1. After 1 s the button begins `Stop ·`, the placeholder reads `Listening… I’ll send when you pause.`, the hint ends `Voice sends when you pause`, and the status line reads `I’ll send when you pause.`
  2. After 5 s more of silence the button still begins `Stop ·` and has never read `Sending in`.

  Tone on for 1 s, then off:
  3. Between 1.9 s and 2.5 s after the tone stops, the button reads `Sending in 2…` and the status line `Sending in 2… speak to keep going.`
  4. A second later the button reads `Sending in 1…`

  Tone on for 0.3 s while it reads `Sending in 1…`:
  5. The button begins `Stop ·` again, the status line reads `I’ll send when you pause.`, and no message has been sent.

  Tone off:
  6. The button reads `Sending in 2…`, `Sending in 1…`, then `Transcribing…`; exactly one message is sent, the stand-in's transcript; the microphone's tracks have ended; the button reads `Voice`.

  After the turn is answered, a second recording, silent throughout:
  7. In 6 s the button never reads `Sending in`. Click Stop: one more message.

  After that turn is answered, a third recording: silent for half a second, tone 1 s, off, 1 s of quiet, then the page reports hidden for 6 s:
  8. While hidden, the button never reads `Sending in` and nothing is sent.
  9. Visible again, the button does not read `Sending in 2…` in the first 1.9 s, and does by 2.6 s.
  10. Click the button while it reads `Sending in 1…`: exactly one more message, and nothing on the page's error console.

  The page loaded with no Web Audio for the app (the stand-in microphone keeps its own):
  11. The hint ends `Voice records until you click Stop`. Recording, the placeholder reads `Listening… click Stop when you’re done.` and the status line `Click Stop when you’re done.`; tone on 1 s, off, 6 s: the button never reads `Sending in`. (Stop cannot send in such a browser, before this plan or after it: turning a recording into a WAV needs Web Audio too.)

  The page loaded with an audio context that stays suspended for the app:
  12. Before recording the hint ends `Voice sends when you pause`. By 3 s after clicking Voice the placeholder reads `Listening… click Stop when you’re done.`, the hint ends `Voice records until you click Stop` and the status line reads `Click Stop when you’re done.` Tone on 1 s, off, 6 s: the button never reads `Sending in`. Click Stop: one message.

  Nothing moves, at 1024×768 and at 375×812:
  13. While the button reads `Sending in 2…`, the message column and `.send-button` have the rectangles they had before the recording began, and `.composer` is no taller than while the button reads `Transcribing…`

- [ ] **Step 2: Run it against the code as it is.** Expected: FAIL at line 1 (the placeholder reads `Listening… click Stop when you’re done.`) and at every line that waits for a countdown or the new wording. Only what the page already does can pass: line 2, the silent recording of line 7, line 8 (nothing counts down or sends while the page is hidden, because nothing does at all yet) and line 11.

- [ ] **Step 3: Feed the detector from `useRecorder`.**

  - Two new pieces of state: `countdown` (`number | null`, starting `null`) and `sendsOnPause` (starting from `canWatchLevel`). Both are returned.
  - In `start()`, after `rec.start()`, two variables local to `start()`: the detector's memory, starting as `NOTHING_HEARD`, and `metered`, false until this recording's first reading. Being local, every recording starts having heard nothing.
  - `watchLevel` is always attached (today only when `onLevel` was given). Its listener, for `(level, loudness)`:
    1. passes `level` to `handlers.current.onLevel`, as today, the closing 0 included;
    2. stops there unless `rec.state === 'recording'` (the closing report, or a reading that lands after the stop);
    3. on this recording's first reading, sets `metered` and `setSendsOnPause(true)`;
    4. takes the reading: `hear(memory, loudness, performance.now(), document.visibilityState === 'visible')`;
    5. asks `secondsLeft`: at `0` it calls `rec.stop()`, the same call Stop makes, so the recording arrives through `onRecorded` exactly as today; otherwise it shows the answer with `setCountdown`.
  - In the existing 250 ms interval: if nothing has been metered and `PAUSE.quietMs` has passed since `began`, `setSendsOnPause(false)`.
  - In `rec.onstop`, right after `releaseMic()`: `setCountdown(null)`.
  - `Handlers` is unchanged. Bring the hook's doc comment up to date: a recording now ends by Stop, by the limit, or by a pause.

- [ ] **Step 4: Show it in `Composer.tsx`.** `VoiceProps` gains the two fields. The button's text is `voiceLabel(voice.state, voice.seconds, voice.countdown)` (the component's own constant of that name goes). The placeholder while recording is `listeningPlaceholder(voice.sendsOnPause)`. The hint's last part is `voiceHint(voice.sendsOnPause)`. While recording with a countdown, the button's `aria-label` is `` `Sending in ${voice.countdown}. Stop recording and send now` ``; otherwise it is as today. The button's `title`, its classes and everything else stay.

- [ ] **Step 5: Pass the two values on in `App.tsx`:** `countdown: recorder.countdown` and `sendsOnPause: recorder.sendsOnPause`, in both the `describePresence({…})` call and the `voice={{…}}` prop.

- [ ] **Step 6: Run the Pause check.** Expected: all thirteen lines PASS, line 13 at both sizes. Run the page's other voice checks ("Recording", the double press of Voice, the voice button). Expected: PASS as before this plan (their tone is on from the start, which is not a voice, so those recordings still end with Stop).

- [ ] **Step 7: Run the whole suite and the type check.** Expected: 204 pass, 0 fail; 0 type errors.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/hooks/useRecorder.ts frontend/src/components/Composer.tsx frontend/src/App.tsx
git commit -m "Send a voice message when you pause"
```

---

## Only the user can check

- With a real microphone, on laptop A: that two seconds of quiet and a two-second countdown feel right, and how the detector copes with their own room. The numbers are one-line changes in `PAUSE`.
- The project's own type check and build: `npm --prefix frontend ci`, then `npm --prefix frontend run build`.

## Known limits, accepted for this stage

1. A short phrase begun the instant the microphone opens may not be heard as a voice, because the room has not been heard yet. Nothing counts down; Stop sends, as today. This is Review Focus 2 from its other side: when the detector cannot tell a short phrase from a noise that was already on, it does not send.
2. Any sound that lasts 0.15 s and then stops is a voice: a long cough, a door, someone else talking. Quiet after it starts the countdown and the recording goes to be transcribed; when no words are found, nothing is sent and the page says so, as today. The other way round, a television or music may leave no quiet at all, and the recording then runs until Stop or the limit, as today. Hearing by level cannot do better; the design names the upgrade. (The design's list of tests says "a cough". The test here is a click, because only a sound shorter than 0.15 s can be told from a voice by its length.)
3. A very short reply ("yes", "stop") can fall under the 0.15 s test. Here that only means clicking Stop. In stage 3 a reopened microphone discards a recording in which no voice was heard, so the stage 3 plan has to settle this before it builds on `heard`.
4. A screen reader announces the status line when it changes, as it does today, so it reads the countdown out. On loudspeakers the microphone can hear that, which stops the countdown each time it starts. Stop still sends.
5. (Added after the whole-branch review.) Room noise that stays is not a voice, however the microphone starts. Two cases are left in which noise louder than the 0.22 floor is still sent to be transcribed with nobody speaking, both behind a microphone that is slow to start: a reading that drops out in the first two to five seconds after the noise appears (the longer the microphone was silent, the longer), and noise that goes away again in its first second or two, as it may when the browser's noise suppression takes it out. To the detector each is a sound that started, lasted and stopped, like the cough of limit 2. Neither has been tried on a real microphone.
6. (Found during the review fix, not changed by it.) The room's level catches up with a sentence said without a break for about three seconds, and from then on the detector takes the sentence for quiet. So the countdown can start sooner than two seconds after such a sentence ends, and now and then in the middle of one (on made-up fluent speech: in about 1 in 400 sentences of six seconds or more, rising to about 1 in 17 for twenty seconds of speech whose dips between words are smaller than the margin). Speaking on stops it only at a sound that rises above the sentence's own level. `windowMs` and `share` are the settings to try if a real voice shows this.

## Calls made in this plan, beyond the design

1. The detector hears each reading's own loudness, not the eased level the core moves to (Task 2 says why).
2. Any sound restarts the two seconds of quiet, and only a sound lasting 0.15 s counts as you having spoken. So a click cannot make Axiom think you have spoken, but a click during the countdown does stop it, at the cost of two more seconds. The design says a click "does not count". Here it does not count as a voice and it does count as not quiet, because the other reading would let a message go while there is still sound, and would count down in the middle of speech whose loud moments are each shorter than 0.15 s.
3. The room's level is the reading a tenth of the way up from the quietest of the last three seconds, not the very quietest: one stray low reading would otherwise pass for the room and make steady noise look like a voice (the test "one odd low reading does not set the room").
4. When unsure, it does not send: a sound already on when the microphone opened is never taken for a voice (Known limit 1 is the price).
5. Readings more than half a second apart are not a steady stream: the quiet starts again. This covers a hidden page, a stalled one and a waking laptop with one rule. The first 0.15 s of a stream is left out.
6. The meter is "not working" when a recording has had no reading after two seconds (`PAUSE.quietMs`: before that no pause could have been heard anyway, and a slow start of the audio does not make the wording flicker), and working again with the next reading.
7. Times in the code are milliseconds, so the tests can state exact moments.
8. (Added after the whole-branch review.) A voice counts once it has stopped, not while it is still sounding: rule 6. As first built, a run of sounds counted as soon as it had lasted 0.15 s, and the reviewer showed that steady room noise behind a microphone that opens silent, fades in or drops a reading was then taken for a voice, counted down and sent with nobody speaking, which the design names as a failure ("room noise sent as a message"). The reviewer's own rule, that the fall must end the run itself, was tried and dropped: the room's level catches up with a sentence said without a break (limit 6), which ends the run without a fall, and on made-up fluent speech that left about two in three three-second sentences unsent. So the fall may come after the run is over, until the quiet has run for `quietMs`, and what held is carried across a hidden page or a stall, as `heard` is. The limit is `quietMs` so that no countdown can start part-way. On the same made-up speech the rule as built sends what the first one sent, but for 3 of 800 six-second sentences whose dips between words are smaller than the margin. The tests added with it are the ones about a slow microphone, a fading-in or dropped reading, a sentence trailing off, the whole countdown showing, and the page out of sight with a voice still sounding.
