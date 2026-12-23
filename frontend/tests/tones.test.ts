import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { playTone, TONE, toneMs, toneNotes } from '../src/lib/voice/tones'

// The two cues of a voice conversation. The page makes them itself: there are no sound files.

afterEach(() => mock.timers.reset())

type Ramp = [kind: 'set' | 'ramp', value: number, at: number]

/** A stand-in for the browser's audio that records what it was asked to play. */
function audio(fault: 'none' | 'no oscillator' | 'never ends' = 'none') {
  const destination = { name: 'loudspeaker' }
  const oscillators: { type: string; hz: number; startAt: number; stopAt: number; to: unknown; onended: (() => void) | null }[] = []
  const gains: { ramps: Ramp[]; to: unknown; disconnected: boolean }[] = []
  const context = {
    currentTime: 12,
    destination,
    createOscillator() {
      if (fault === 'no oscillator') throw new Error('the audio has gone')
      const oscillator = {
        type: 'square',
        frequency: { value: 0 },
        hz: 0,
        startAt: -1,
        stopAt: -1,
        to: null as unknown,
        onended: null as (() => void) | null,
        connect(target: unknown) {
          oscillator.to = target
        },
        start(at: number) {
          oscillator.startAt = at
          oscillator.hz = oscillator.frequency.value
        },
        stop(at: number) {
          oscillator.stopAt = at
        },
      }
      oscillators.push(oscillator)
      return oscillator
    },
    createGain() {
      const made = {
        ramps: [] as Ramp[],
        to: null as unknown,
        disconnected: false,
        gain: {
          setValueAtTime: (value: number, at: number) => void made.ramps.push(['set', value, at]),
          linearRampToValueAtTime: (value: number, at: number) => void made.ramps.push(['ramp', value, at]),
        },
        connect(target: unknown) {
          made.to = target
        },
        disconnect() {
          made.disconnected = true
        },
      }
      gains.push(made)
      return made
    },
  }
  return {
    context: context as unknown as AudioContext,
    oscillators,
    gains,
    destination,
    /** The browser reports that every note has ended. */
    end: () => {
      if (fault !== 'never ends') for (const oscillator of oscillators) oscillator.onended?.()
    },
  }
}

const settled = async (promise: Promise<void>) => {
  let done = false
  void promise.then(() => (done = true))
  for (let turn = 0; turn < 3; turn++) await new Promise((resolve) => setImmediate(resolve))
  return done
}

test('the rising tone goes up and the falling tone goes down, from the same first note', () => {
  const [up1, up2] = toneNotes('rising')
  const [down1, down2] = toneNotes('falling')
  assert.ok(up2.hz > up1.hz)
  assert.ok(down2.hz < down1.hz)
  assert.equal(up1.hz, down1.hz)
})

test('both tones are two notes, one straight after the other, and short', () => {
  for (const kind of ['rising', 'falling'] as const) {
    const notes = toneNotes(kind)
    assert.equal(notes.length, 2)
    assert.deepEqual(notes.map((note) => [note.atMs, note.ms]), [[0, TONE.noteMs], [TONE.noteMs, TONE.noteMs]])
    assert.equal(toneMs(kind), 2 * TONE.noteMs)
    assert.ok(toneMs(kind) <= 200, 'well inside the half second before the microphone opens')
  }
})

test('the tones are quiet', () => {
  assert.ok(TONE.gain > 0 && TONE.gain <= 0.05)
})

test('a tone is played as its notes, each at its time, straight to the loudspeaker', () => {
  const a = audio()
  void playTone(a.context, 'rising')
  assert.deepEqual(a.oscillators.map((o) => [o.type, o.hz, o.startAt, Number(o.stopAt.toFixed(3))]), [['sine', 587, 12, 12.08], ['sine', 880, 12.08, 12.16]])
  assert.equal(a.oscillators.every((o, index) => o.to === a.gains[index]), true)
  assert.equal(a.gains.every((gain) => gain.to === a.destination), true)
})

test('each note fades in and out, and is never louder than the quiet level', () => {
  const a = audio()
  void playTone(a.context, 'falling')
  for (const gain of a.gains) {
    assert.deepEqual(gain.ramps.map(([kind, value]) => [kind, value]), [['set', 0], ['ramp', TONE.gain], ['set', TONE.gain], ['ramp', 0]])
    const times = gain.ramps.map(([, , at]) => at)
    assert.deepEqual(times, [...times].sort((x, y) => x - y), 'in order')
    assert.ok(Math.max(...gain.ramps.map(([, value]) => value)) <= TONE.gain)
  }
})

test('a tone is over when its last note has ended, and not before', async () => {
  const a = audio()
  const played = playTone(a.context, 'rising')
  a.oscillators[0].onended?.()
  assert.equal(await settled(played), false)
  a.oscillators[1].onended?.()
  assert.equal(await settled(played), true)
  assert.equal(a.gains.every((gain) => gain.disconnected), true, 'nothing is left connected')
})

test('if the browser never reports the end, the tone is over a moment after it should have been', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const a = audio('never ends')
  const played = playTone(a.context, 'rising')
  mock.timers.tick(2 * TONE.noteMs)
  assert.equal(await settled(played), false)
  mock.timers.tick(150)
  assert.equal(await settled(played), true)
})

test('a tone that cannot be played is skipped, at once and without an error', async () => {
  const a = audio('no oscillator')
  assert.equal(await settled(playTone(a.context, 'falling')), true)
})

test('the heard note is one short note, the one both other cues begin with', () => {
  assert.deepEqual(toneNotes('heard'), [{ hz: 587, atMs: 0, ms: TONE.noteMs }])
  assert.equal(toneMs('heard'), TONE.noteMs)
  assert.equal(toneNotes('rising')[0].hz, 587)
  assert.equal(toneNotes('falling')[0].hz, 587)
})

test('the heard note plays like the others: one oscillator, over when it ends', async () => {
  const { context, oscillators } = audio()
  const played = playTone(context as unknown as AudioContext, 'heard')
  assert.equal(oscillators.length, 1)
  assert.equal(oscillators[0].hz, 587)
  oscillators[0].onended?.()
  await played
})
