import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hear, NOTHING_HEARD, nothingSaid, PAUSE, secondsLeft, voiceIn, type PauseState } from '../src/lib/voice/pause'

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
  let firstAt: number | null = null
  let zeroAt: number | null = null
  const take = (level: number, visible: boolean) => {
    state = hear(state, level, at, visible)
    const left = secondsLeft(state)
    if (left === null) return
    counted = true
    firstAt ??= at
    if (left === 0) zeroAt ??= at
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
    /** From the first moment a countdown showed to the first moment one ran out, or null if none has run out. */
    shown: () => (firstAt === null || zeroAt === null ? null : zeroAt - firstAt),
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

test('a click before you speak does not stop your voice being heard', () => {
  const r = recording().hears(QUIET, 1000).hears(0.9, TICK).hears(QUIET, 500).hears(VOICE, 1000).hears(QUIET, PAUSE.quietMs - TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('a voice that falls back to exactly the level it rose above has stopped', () => {
  const r = recording().hears(QUIET, 1000).hears(VOICE, 1000).hears(PAUSE.floor, PAUSE.quietMs - TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(PAUSE.floor, TICK).left(), FROM)
})

test('steady room noise is not a voice', () => {
  assert.equal(recording().hears(hum, 60_000).counted(), false)
})

test('a sound too faint to be speech is never a voice', () => {
  const faint = PAUSE.floor - 0.01 // well above this quiet room, and still under the floor
  assert.ok(faint > QUIET + PAUSE.margin)
  for (const ms of [1000, 3000]) {
    assert.equal(recording().hears(QUIET, 1000).hears(faint, ms).hears(QUIET, 30_000).counted(), false, `faint for ${ms} ms`)
  }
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

test('one odd low reading does not hold up the pause', () => {
  const r = recording().hears(hum, 2000).hears(0.75, 2000).hears(hum, 500).hears(0, TICK).hears(hum, PAUSE.quietMs - 500 - 2 * TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(hum, TICK).left(), FROM)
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

test('a pause is found in a noisy room though the microphone’s first readings were silent', () => {
  const r = recording().hears(0, PAUSE.settleMs - TICK).hears(hum, 200).hears(0.75, 1000).hears(hum, PAUSE.quietMs - TICK)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(hum, TICK).left(), FROM)
})

test('a microphone that starts silent and then picks up the room has not heard a voice', () => {
  for (const silent of [200, 300, 2000]) {
    assert.equal(recording().hears(0, silent).hears(hum, 60_000).counted(), false, `silent for its first ${silent} ms`)
  }
})

test('room noise that fades in is not a voice', () => {
  const fadesIn = (index: number) => (index < 7 ? index * 0.05 : hum(index)) // 350 ms from nothing up to the fan
  assert.equal(recording().hears(fadesIn, 60_000).counted(), false)
})

test('a reading dropped in a noisy room’s first moments does not make the noise a voice', () => {
  const dropped = (index: number) => (index === 3 ? 0 : hum(index))
  assert.equal(recording().hears(dropped, 60_000).counted(), false)
})

test('noise a slow microphone brought in is not a voice when it stops much later', () => {
  assert.equal(recording().hears(0, 300).hears(hum, 20_000).hears(QUIET, 30_000).counted(), false)
})

test('a sentence spoken without a break, trailing off at its end, is heard when it ends', () => {
  const fluent = (index: number) => (index % 8 === 7 ? 0.5 : 0.7 + (index % 2 ? 0.04 : -0.04)) // words run together: only a shallow dip between them
  const r = recording().hears(QUIET, 1000).hears(fluent, 2600).hears(0.58, 600)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(QUIET, PAUSE.quietMs).counted(), true)
})

test('nothing is sent without the whole countdown showing, whatever a slow microphone and a dropped reading do', () => {
  for (let ms = 250; ms <= 8000; ms += 250) {
    const r = recording().hears(0, 300).hears(hum, ms).hears(0, TICK).hears(hum, 10_000)
    assert.ok(r.shown() === null || r.shown() === PAUSE.countdownMs, `a reading dropped ${ms} ms into the noise: the countdown showed for ${r.shown()} ms`)
  }
})

test('a voice still sounding when the page went out of sight is heard once you are back', () => {
  const r = recording().hears(QUIET, 1000).hears(VOICE, 1000).hears(VOICE, 2000, false).hears(QUIET, PAUSE.quietMs)
  assert.equal(r.counted(), false)
  assert.equal(r.hears(QUIET, TICK).left(), FROM)
})

test('noise that has become the room is still the room after the page has been out of sight', () => {
  const r = recording().hears(0, 300).hears(hum, 6000).hears(hum, 1000, false).hears(hum, 500).hears(0, TICK).hears(hum, 10_000)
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

// ---------- a window Axiom reopened: has anything been said? ----------

/** Feeds stretches of sound and gives back what the detector remembers, with the clock. */
function window() {
  let state: PauseState = NOTHING_HEARD
  const opened = 1000
  let at = opened
  const self = {
    hears(level: number, ms: number) {
      for (let index = 0; index < ms / TICK; index++) {
        at += TICK
        state = hear(state, level, at)
      }
      return self
    },
    voice: () => voiceIn(state),
    nothing: (limitMs = 8000) => nothingSaid(state, opened, at, limitMs),
  }
  return self
}

test('eight seconds of a quiet room is nothing said, and a moment less is not yet', () => {
  assert.equal(window().hears(QUIET, 7950).nothing(), false)
  assert.equal(window().hears(QUIET, 8000).nothing(), true)
  assert.equal(window().hears(QUIET, 8000).voice(), false)
})

test('once a voice has been heard, the quiet that follows is never "nothing said"', () => {
  const w = window().hears(QUIET, 1000).hears(VOICE, 800).hears(QUIET, 9000)
  assert.equal(w.voice(), true)
  assert.equal(w.nothing(), false)
})

test('someone in mid-sentence when the eight seconds are up is not cut off', () => {
  const w = window().hears(QUIET, 7500).hears(VOICE, 600)
  assert.equal(w.nothing(), false, 'a sound that has lasted may be a voice')
  assert.equal(w.voice(), true)
  assert.equal(w.hears(VOICE, 3000).hears(QUIET, 500).nothing(), false, 'and once it stops, it was one')
})

test('a click or a knock is not a voice', () => {
  const w = window().hears(QUIET, 1000).hears(VOICE, 100).hears(QUIET, 7000)
  assert.equal(w.voice(), false)
  assert.equal(w.nothing(), true)
})

test('a noise that comes on and stays only delays the end: once it has become the room, nothing was said', () => {
  const w = window().hears(QUIET, 6000).hears(NOISE, 2500)
  assert.equal(w.nothing(), false, 'for a while it may be a voice')
  assert.equal(w.hears(NOISE, 6000).nothing(), true)
})
