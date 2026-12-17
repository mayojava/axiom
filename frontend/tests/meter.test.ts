import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { canWatchLevel, watchLevel } from '../src/lib/core/meter'

// Stand-ins for the two browser features the meter uses: the interval timer and Web Audio.
type Ticker = { tick: (times?: number) => void; running: () => number }
type Audio = { opened: number; closed: number; connected: number; disconnected: number; state: 'running' | 'suspended' }

const real = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, AudioContext: (globalThis as Record<string, unknown>).AudioContext }
const stream = {} as MediaStream
let timers: Ticker
let audio: Audio

function standInTimers(): Ticker {
  const callbacks = new Map<number, () => void>()
  let next = 1
  Object.assign(globalThis, {
    setInterval: (callback: () => void) => {
      callbacks.set(next, callback)
      return next++
    },
    clearInterval: (id: number) => void callbacks.delete(id),
  })
  return {
    tick: (times = 1) => {
      for (let count = 0; count < times; count++) for (const callback of [...callbacks.values()]) callback()
    },
    running: () => callbacks.size,
  }
}

/** Web Audio whose microphone sits at a steady level, in decibels below full scale. */
function standInAudio(decibels: number, fault: 'none' | 'refuses' | 'no source' | 'no reading' | 'suspended' = 'none'): Audio {
  const counts: Audio = { opened: 0, closed: 0, connected: 0, disconnected: 0, state: fault === 'suspended' ? 'suspended' : 'running' }
  const amplitude = 10 ** (decibels / 20)
  class FakeAudioContext {
    get state() {
      return counts.state
    }
    constructor() {
      if (fault === 'refuses') throw new Error('Web Audio is not allowed here')
      counts.opened++
    }
    createAnalyser() {
      return {
        fftSize: 2048,
        getFloatTimeDomainData(samples: Float32Array) {
          if (fault === 'no reading') throw new Error('the stream has gone')
          samples.fill(amplitude)
        },
      }
    }
    createMediaStreamSource() {
      if (fault === 'no source') throw new Error('the stream has no audio track')
      return { connect: () => void counts.connected++, disconnect: () => void counts.disconnected++ }
    }
    resume() {
      return Promise.resolve()
    }
    close() {
      counts.closed++
      return Promise.resolve()
    }
  }
  Object.assign(globalThis, { AudioContext: FakeAudioContext })
  return counts
}

beforeEach(() => {
  timers = standInTimers()
  audio = standInAudio(-12)
})

afterEach(() => {
  Object.assign(globalThis, real)
})

test('reports a rising level for a loud stream', () => {
  const levels: number[] = []
  watchLevel(stream, (level) => levels.push(level))
  timers.tick(10) // half a second
  assert.equal(levels.length, 10)
  assert.ok(levels[0] > 0 && levels[0] < levels[9], `the level did not rise: ${levels}`)
  assert.ok(levels[9] > 0.9, `the level only reached ${levels[9]}`)
})

test('reports silence as zero', () => {
  audio = standInAudio(-90)
  const levels: number[] = []
  watchLevel(stream, (level) => levels.push(level))
  timers.tick(4)
  assert.deepEqual(levels, [0, 0, 0, 0])
})

test('stopping reports zero and closes the audio context', () => {
  const levels: number[] = []
  const stop = watchLevel(stream, (level) => levels.push(level))
  timers.tick(3)
  stop()
  assert.equal(levels.at(-1), 0)
  assert.deepEqual([audio.opened, audio.closed, audio.disconnected, timers.running()], [1, 1, 1, 0])
})

test('reports nothing more after it is stopped', () => {
  const levels: number[] = []
  const stop = watchLevel(stream, (level) => levels.push(level))
  timers.tick(2)
  stop()
  const reported = levels.length
  timers.tick(5)
  assert.equal(levels.length, reported)
})

test('stopping twice is harmless', () => {
  const levels: number[] = []
  const stop = watchLevel(stream, (level) => levels.push(level))
  stop()
  stop()
  assert.deepEqual(levels, [0])
  assert.equal(audio.closed, 1)
})

test('recording carries on when Web Audio is missing', () => {
  delete (globalThis as Record<string, unknown>).AudioContext
  const levels: number[] = []
  const stop = watchLevel(stream, (level) => levels.push(level))
  timers.tick(10)
  assert.deepEqual(levels, [])
  assert.equal(timers.running(), 0)
  assert.doesNotThrow(stop)
})

test('recording carries on when Web Audio refuses', () => {
  audio = standInAudio(-12, 'refuses')
  const levels: number[] = []
  const stop = watchLevel(stream, (level) => levels.push(level))
  timers.tick(10)
  assert.deepEqual(levels, [])
  assert.doesNotThrow(stop)
})

test('closes the audio context when the stream cannot be read', () => {
  audio = standInAudio(-12, 'no source')
  const levels: number[] = []
  const stop = watchLevel(stream, (level) => levels.push(level))
  timers.tick(10)
  assert.deepEqual(levels, [])
  assert.deepEqual([audio.opened, audio.closed, timers.running()], [1, 1, 0])
  assert.doesNotThrow(stop)
  assert.equal(audio.closed, 1)
})

test('a reading that fails is skipped, not thrown', () => {
  audio = standInAudio(-12, 'no reading')
  const levels: number[] = []
  watchLevel(stream, (level) => levels.push(level))
  assert.doesNotThrow(() => timers.tick(3))
  assert.deepEqual(levels, [])
})

test('a listener that throws does not stop the meter', () => {
  let calls = 0
  watchLevel(stream, () => {
    calls++
    throw new Error('the listener broke')
  })
  assert.doesNotThrow(() => timers.tick(3))
  assert.equal(calls, 3)
})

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
