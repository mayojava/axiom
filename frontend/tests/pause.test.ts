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
