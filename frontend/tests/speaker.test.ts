import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { createSpeaker, LINE_MOST, type Browser } from '../src/lib/voice/speaker'
import type { VoiceChoice } from '../src/lib/voice/voices'

// The speaker is the page's only code that makes sound. Here the browser's audio and its own
// speech are stand-ins, so every rule can be checked without a loudspeaker.

const KOKORO: VoiceChoice = { kind: 'kokoro', name: 'af_heart' }
const SAMANTHA: VoiceChoice = { kind: 'system', name: 'Samantha', voiceURI: 'uri:Samantha', reason: 'The voice server is offline.' }
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
/** Lets everything that is ready to run, run. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

afterEach(() => mock.timers.reset())

class Source {
  buffer: unknown = null
  started = false
  stopped = false
  onended: (() => void) | null = null
  connect() {}
  disconnect() {}
  start() {
    this.started = true
  }
  stop() {
    this.stopped = true
    this.onended?.()
  }
  /** The clip plays to its end. */
  end() {
    this.onended?.()
  }
}

type Options = {
  audio?: boolean // false: the browser has no Web Audio
  state?: 'running' | 'suspended'
  resumes?: boolean // false: resume() never lets sound start
  loud?: number // the size of the samples the analyser reads
  fetch?: (text: string) => Promise<ArrayBuffer> | ArrayBuffer
  synth?: boolean // false: the browser has no speech of its own
  onLevel?: (level: number) => void
  oscillators?: boolean // false: the audio cannot make a tone
}

/** One note of a tone, as the stand-in audio was asked to play it. */
class Note {
  frequency = { value: 0 }
  type = ''
  onended: (() => void) | null = null
  to: unknown = null
  connect(target: unknown) {
    this.to = target
  }
  start() {}
  stop() {}
}

function rig(options: Options = {}) {
  const contexts: Context[] = []
  class Context {
    state = options.state ?? 'running'
    destination = {}
    sources: Source[] = []
    notes: Note[] = []
    analysers: { connected: number }[] = []
    currentTime = 0
    resumed = 0
    closed = false
    constructor() {
      contexts.push(this)
    }
    resume() {
      this.resumed++
      if (options.resumes === false) return new Promise<void>(() => {})
      this.state = 'running'
      return Promise.resolve()
    }
    close() {
      this.closed = true
      return Promise.resolve()
    }
    createAnalyser() {
      return { fftSize: 0, connect() {}, getFloatTimeDomainData: (samples: Float32Array) => void samples.fill(options.loud ?? 0) }
    }
    createOscillator() {
      if (options.oscillators === false) throw new Error('the audio has gone')
      const note = new Note()
      this.notes.push(note)
      return note
    }
    createGain() {
      const ramp = () => {}
      return { gain: { setValueAtTime: ramp, linearRampToValueAtTime: ramp }, connect() {}, disconnect() {}, isGain: true }
    }
    createBufferSource() {
      const source = new Source()
      this.sources.push(source)
      return source
    }
    decodeAudioData(sound: ArrayBuffer, ok: (clip: unknown) => void, bad: (error: Error) => void) {
      const text = new TextDecoder().decode(sound)
      if (text.startsWith('not sound')) bad(new Error('unknown format'))
      else ok({ clip: text })
    }
  }

  type Said = { text: string; voice: { name: string } | null; lang: string; onend: (() => void) | null; onerror: ((event: { error: string }) => void) | null }
  const spoken: Said[] = []
  let cancels = 0
  const synth = {
    getVoices: () => [
      { name: 'Thomas', lang: 'fr-FR', voiceURI: 'uri:Thomas', localService: true, default: true },
      { name: 'Samantha', lang: 'en-US', voiceURI: 'uri:Samantha', localService: true, default: false },
    ],
    speak: (utterance: Said) => void spoken.push(utterance),
    cancel: () => {
      cancels++
      spoken.at(-1)?.onerror?.({ error: 'canceled' }) // what a browser reports for speech that was cut off
    },
  }
  class Utterance {
    voice = null
    lang = ''
    onend = null
    onerror = null
    text: string
    constructor(text: string) {
      this.text = text
    }
  }

  const fetched: { text: string; signal: AbortSignal }[] = []
  const levels: number[] = []
  const browser = {
    Audio: options.audio === false ? undefined : Context,
    synth: options.synth === false ? undefined : synth,
    Utterance: options.synth === false ? undefined : Utterance,
  } as unknown as Browser
  const speaker = createSpeaker(
    {
      fetchSpeech: async (text, signal) => {
        fetched.push({ text, signal })
        return options.fetch ? options.fetch(text) : bytes(text)
      },
      onLevel: options.onLevel ?? ((level) => void levels.push(level)),
    },
    browser,
  )
  return { speaker, contexts, fetched, levels, spoken, cancels: () => cancels, sources: () => contexts[0]?.sources ?? [] }
}

const never = () => new Promise<ArrayBuffer>(() => {})

// ---------- Kokoro ----------

test('Kokoro says the sentences in order, and has finished when the last one ends', async () => {
  const r = rig()
  const said = r.speaker.say('It is raining. Take an umbrella.', KOKORO)
  await settle()
  const [first] = r.sources()
  assert.deepEqual([first.buffer, first.started], [{ clip: 'It is raining.' }, true])
  assert.deepEqual(r.fetched.map((asked) => asked.text), ['It is raining.', 'Take an umbrella.'], 'the second is fetched while the first plays')
  assert.equal(r.sources().length, 1, 'the second waits for the first to end')
  first.end()
  await settle()
  const second = r.sources()[1]
  assert.deepEqual([second.buffer, second.started], [{ clip: 'Take an umbrella.' }, true])
  second.end()
  assert.equal(await said, 'finished')
})

test('the level follows Axiom’s voice, and falls to nothing when it has finished', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const r = rig({ loud: 0.1 })
  const said = r.speaker.say('Hello.', KOKORO)
  await settle()
  assert.deepEqual(r.levels, [], 'no reading has been taken yet')
  mock.timers.tick(50)
  mock.timers.tick(50)
  mock.timers.tick(50)
  assert.equal(r.levels.length, 3)
  assert.ok(r.levels[0] > 0.3 && r.levels[2] > r.levels[0] && r.levels[2] <= 0.8, `${r.levels}`)
  r.sources()[0].end()
  assert.equal(await said, 'finished')
  assert.equal(r.levels.at(-1), 0)
  const count = r.levels.length
  mock.timers.tick(500)
  assert.equal(r.levels.length, count, 'nothing is read once the speech is over')
})

test('stopping cuts the sound at once, gives up the sentence on its way and reports silence', async () => {
  const r = rig({ fetch: (text) => (text === 'Two.' ? never() : bytes(text)) })
  const said = r.speaker.say('One. Two. Three.', KOKORO)
  await settle()
  r.speaker.stop()
  assert.equal(r.sources()[0].stopped, true, 'the sound stops in the same instant')
  assert.equal(r.levels.at(-1), 0)
  assert.equal(r.fetched[1].signal.aborted, true)
  assert.equal(await said, 'stopped')
  assert.deepEqual(r.fetched.map((asked) => asked.text), ['One.', 'Two.'])
  assert.equal(r.sources().length, 1)
})

test('stopping before the first sentence has arrived plays nothing', async () => {
  const r = rig({ fetch: never })
  const said = r.speaker.say('One. Two.', KOKORO)
  await settle()
  r.speaker.stop()
  assert.equal(await said, 'stopped')
  assert.equal(r.sources().length, 0)
})

test('stopping when nothing is being said does nothing', () => {
  const r = rig()
  r.speaker.stop()
  assert.deepEqual(r.levels, [])
})

test('saying something new stops what was being said', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const r = rig({ loud: 0.1 })
  const first = r.speaker.say('The first answer.', KOKORO)
  await settle()
  const second = r.speaker.say('The second answer.', KOKORO)
  assert.equal(r.sources()[0].stopped, true)
  assert.equal(await first, 'stopped')
  await settle()
  assert.deepEqual(r.sources()[1].buffer, { clip: 'The second answer.' })
  const readings = r.levels.length
  mock.timers.tick(50)
  assert.equal(r.levels.length, readings + 1, 'the first answer ending does not stop the reading of the second')
  assert.ok(r.levels.at(-1)! > 0)
  r.sources()[1].end()
  assert.equal(await second, 'finished')
  assert.equal(r.levels.at(-1), 0)
})

test('a sentence the voice server cannot say fails with its reason, after the one that is playing', async () => {
  const r = rig({ fetch: (text) => (text === 'Two.' ? Promise.reject(new Error('Axiom’s voice isn’t ready: Loading Kokoro…')) : bytes(text)) })
  const said = r.speaker.say('One. Two. Three.', KOKORO)
  await settle()
  r.sources()[0].end()
  await assert.rejects(said, /Loading Kokoro…/)
  assert.deepEqual(r.fetched.map((asked) => asked.text), ['One.', 'Two.'], 'nothing later is asked for')
  assert.equal(r.sources().length, 1, 'nothing more is played')
  assert.equal(r.levels.at(-1), 0)
})

test('sound the browser cannot decode fails in plain words', async () => {
  const r = rig({ fetch: () => bytes('not sound at all') })
  await assert.rejects(r.speaker.say('Hello.', KOKORO), /could not play the sound/)
  assert.equal(r.sources().length, 0)
})

test('a browser with no Web Audio says so, and asks the voice server for nothing', async () => {
  const r = rig({ audio: false })
  await assert.rejects(r.speaker.say('Hello.', KOKORO), /can’t play Axiom’s voice/)
  assert.deepEqual(r.fetched, [])
})

test('a browser that will not let sound start says so, and asks the voice server for nothing', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const r = rig({ state: 'suspended', resumes: false })
  const said = r.speaker.say('Hello.', KOKORO)
  const failed = assert.rejects(said, /not letting Axiom play sound/)
  await settle()
  mock.timers.tick(1500)
  await failed
  assert.deepEqual(r.fetched, [])
  assert.equal(r.levels.at(-1), 0)
})

test('priming wakes the sound up, and the same audio context then serves every answer', async () => {
  const r = rig({ state: 'suspended' })
  r.speaker.prime()
  assert.equal(r.contexts.length, 1)
  assert.deepEqual([r.contexts[0].resumed, r.contexts[0].state], [1, 'running'])
  r.speaker.prime()
  for (const answer of ['One.', 'Two.']) {
    const said = r.speaker.say(answer, KOKORO)
    await settle()
    r.sources().at(-1)!.end()
    assert.equal(await said, 'finished')
  }
  assert.equal(r.contexts.length, 1)
  assert.equal(r.contexts[0].resumed, 1, 'a context that is running is not resumed again')
})

test('without priming, the first answer wakes the sound up itself', async () => {
  const r = rig({ state: 'suspended' })
  const said = r.speaker.say('Hello.', KOKORO)
  await settle()
  r.sources()[0].end()
  assert.equal(await said, 'finished')
  assert.equal(r.contexts[0].resumed, 1)
})

test('priming in a browser with no Web Audio is harmless', () => {
  assert.doesNotThrow(() => rig({ audio: false }).speaker.prime())
})

test('with no voice to answer with, it fails with the reason', async () => {
  const r = rig()
  await assert.rejects(r.speaker.say('Hello.', { kind: 'none', reason: 'The voice server is offline.' }), /The voice server is offline\./)
  assert.deepEqual(r.fetched, [])
})

test('with nothing to say it has finished at once', async () => {
  const r = rig({ audio: false })
  assert.equal(await r.speaker.say('  ', KOKORO), 'finished')
})

test('a level listener that breaks does not stop the speech', async () => {
  const r = rig({
    onLevel: () => {
      throw new Error('the core is gone')
    },
  })
  const said = r.speaker.say('Hello.', SAMANTHA)
  await settle()
  r.spoken[0].onend!()
  assert.equal(await said, 'finished')
})

test('putting the speaker away stops the speech and closes the audio', async () => {
  const r = rig()
  const said = r.speaker.say('Hello there.', KOKORO)
  await settle()
  r.speaker.dispose()
  assert.equal(await said, 'stopped')
  assert.equal(r.contexts[0].closed, true)
  assert.equal(await r.speaker.say('Again.', KOKORO), 'stopped', 'a speaker that was put away says nothing more')
})

// ---------- the Mac's own voice ----------

test('the Mac’s own voice says each sentence with the chosen voice, and has finished when the browser says so', async () => {
  const r = rig()
  const said = r.speaker.say('It is raining. Take an umbrella.', SAMANTHA)
  await settle()
  assert.equal(r.spoken.length, 1)
  assert.deepEqual([r.spoken[0].text, r.spoken[0].voice?.name, r.spoken[0].lang], ['It is raining.', 'Samantha', 'en-US'])
  assert.deepEqual(r.levels, [0.25], 'the browser gives no sound to read, so the level is held low and steady')
  r.spoken[0].onend!()
  await settle()
  assert.equal(r.spoken[1].text, 'Take an umbrella.')
  r.spoken[1].onend!()
  assert.equal(await said, 'finished')
  assert.equal(r.levels.at(-1), 0)
  assert.deepEqual(r.fetched, [], 'the voice server is not asked')
})

test('a chosen voice that has gone is replaced by the browser’s own choice', async () => {
  const r = rig()
  const said = r.speaker.say('Hello.', { ...SAMANTHA, voiceURI: 'uri:Gone' })
  await settle()
  assert.equal(r.spoken[0].voice, null)
  r.spoken[0].onend!()
  assert.equal(await said, 'finished')
})

test('stopping cuts the Mac’s own voice off', async () => {
  const r = rig()
  const said = r.speaker.say('One. Two.', SAMANTHA)
  await settle()
  r.speaker.stop()
  assert.equal(r.cancels(), 1)
  assert.equal(await said, 'stopped')
  assert.equal(r.spoken.length, 1)
  assert.equal(r.levels.at(-1), 0)
})

test('a Mac voice that fails gives the browser’s reason', async () => {
  const r = rig()
  const said = r.speaker.say('One. Two.', SAMANTHA)
  await settle()
  r.spoken[0].onerror!({ error: 'synthesis-failed' })
  await assert.rejects(said, /This Mac’s own voice could not speak \(synthesis-failed\)/)
  assert.equal(r.spoken.length, 1)
  assert.equal(r.levels.at(-1), 0)
})

test('a Mac voice that never says it has finished is given up on, not guessed at', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const r = rig()
  const said = r.speaker.say('Hello.', SAMANTHA)
  const failed = assert.rejects(said, /did not say when it had finished/)
  await settle()
  mock.timers.tick(10_000 + 120 * 'Hello.'.length - 1)
  await settle()
  assert.equal(r.cancels(), 0, 'not before the wait is over')
  mock.timers.tick(1)
  await failed
  assert.equal(r.cancels(), 1)
})

test('a browser with no speech of its own says so', async () => {
  const r = rig({ synth: false })
  await assert.rejects(r.speaker.say('Hello.', SAMANTHA), /can’t speak with this Mac’s own voice/)
})

// ---------- the tones ----------

/** Whether the promise has settled, once everything that is ready has run. */
async function over(promise: Promise<void>) {
  let done = false
  void promise.then(() => (done = true))
  await settle()
  return done
}

test('a tone plays on the speaker’s one audio context, and is over when its last note ends', async () => {
  const r = rig()
  const said = r.speaker.say('Hello.', KOKORO)
  await settle()
  r.sources()[0].end()
  await said
  const reported = r.levels.length
  const toned = r.speaker.tone('rising')
  assert.equal(r.contexts.length, 1, 'no second audio context')
  const notes = r.contexts[0].notes
  assert.deepEqual(notes.map((note) => note.frequency.value), [587, 880])
  assert.equal(notes.every((note) => (note.to as { isGain?: boolean }).isGain), true, 'through its own volume, not the level reader')
  notes[0].onended?.()
  assert.equal(await over(toned), false)
  notes[1].onended?.()
  assert.equal(await over(toned), true)
  assert.equal(r.levels.length, reported, 'a cue is not Axiom’s voice: the core does not move with it')
})

test('a tone before Axiom has said anything makes the audio it needs', async () => {
  const r = rig()
  void r.speaker.tone('falling')
  assert.equal(r.contexts.length, 1)
  assert.deepEqual(r.contexts[0].notes.map((note) => note.frequency.value), [587, 392])
})

test('with no audio in the browser, a tone is skipped at once', async () => {
  const r = rig({ audio: false })
  assert.equal(await over(r.speaker.tone('rising')), true)
})

test('a tone does not wait for sound the browser has not let start', async () => {
  const r = rig({ state: 'suspended', resumes: false })
  assert.equal(await over(r.speaker.tone('rising')), true)
  assert.equal(r.contexts[0].notes.length, 0)
})

test('a tone that cannot be made is skipped, and the speaker still speaks', async () => {
  const r = rig({ oscillators: false })
  assert.equal(await over(r.speaker.tone('falling')), true)
  const said = r.speaker.say('Hello.', KOKORO)
  await settle()
  r.sources()[0].end()
  assert.equal(await said, 'finished')
})

test('a tone does not cut off what Axiom is saying, and stopping the speech leaves the tone to finish', async () => {
  const r = rig()
  const said = r.speaker.say('Hello.', KOKORO)
  await settle()
  const toned = r.speaker.tone('falling')
  assert.equal(r.sources()[0].stopped, false)
  r.speaker.stop()
  assert.equal(await said, 'stopped')
  assert.equal(await over(toned), false)
  for (const note of r.contexts[0].notes) note.onended?.()
  assert.equal(await over(toned), true)
})

test('after the speaker is put away there are no tones', async () => {
  const r = rig()
  r.speaker.dispose()
  assert.equal(await over(r.speaker.tone('rising')), true)
  assert.equal(r.contexts.length, 0)
})

// ---------- lines: the short things Axiom says while it works ----------

const LINE = 'One moment.'
/** A rig whose speaker has these lines kept ready. */
async function kept(lines: string[] = [LINE], options: Options = {}) {
  const r = rig(options)
  r.speaker.prepare(lines, KOKORO)
  for (let turn = 0; turn <= lines.length; turn++) await settle()
  return r
}

test('the lines are fetched ahead, each once and one at a time', async () => {
  const waiting: ((sound: ArrayBuffer) => void)[] = []
  const r = rig({ fetch: () => new Promise<ArrayBuffer>((resolve) => waiting.push(resolve)) })
  r.speaker.prepare(['One moment.', 'On it.'], KOKORO)
  await settle()
  assert.deepEqual(r.fetched.map((asked) => asked.text), ['One moment.'], 'the second waits for the first')
  waiting[0](bytes('One moment.'))
  await settle()
  assert.deepEqual(r.fetched.map((asked) => asked.text), ['One moment.', 'On it.'])
  waiting[1](bytes('On it.'))
  await settle()
  r.speaker.prepare(['One moment.', 'On it.'], KOKORO)
  await settle()
  assert.equal(r.fetched.length, 2, 'what is kept is not asked for again')
  assert.equal(r.contexts.length, 0, 'keeping lines ready makes no sound and wakes no audio')
})

test('only Kokoro needs its lines fetched', async () => {
  const r = rig()
  r.speaker.prepare([LINE], SAMANTHA)
  r.speaker.prepare([LINE], { kind: 'none', reason: 'No voice.' })
  await settle()
  assert.deepEqual(r.fetched, [])
})

test('a kept line is said at once, without asking the voice server', async () => {
  const r = await kept()
  r.speaker.prime()
  const said = r.speaker.line(LINE, KOKORO)
  await settle()
  const [source] = r.sources()
  assert.deepEqual([source.buffer, source.started], [{ clip: LINE }, true])
  assert.equal(r.fetched.length, 1, 'only the fetch that kept it')
  source.end()
  assert.equal(await said, 'said')
})

test('a line can be said again and again from the one kept clip', async () => {
  const r = await kept()
  for (const index of [0, 1, 2]) {
    const said = r.speaker.line(LINE, KOKORO)
    await settle()
    r.sources()[index].end()
    assert.equal(await said, 'said')
  }
  assert.equal(r.fetched.length, 1)
})

test('the level moves with a line, and falls to nothing when it ends', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const r = rig({ loud: 0.1 })
  r.speaker.prepare([LINE], KOKORO)
  await settle()
  await settle()
  const said = r.speaker.line(LINE, KOKORO)
  await settle()
  mock.timers.tick(50)
  assert.ok(r.levels.at(-1)! > 0)
  r.sources()[0].end()
  await said
  assert.equal(r.levels.at(-1), 0)
})

test('a line that is not kept is skipped: it is never waited for', async () => {
  const r = await kept()
  assert.equal(await r.speaker.line('On it.', KOKORO), 'skipped')
  assert.equal(await r.speaker.line(LINE, { kind: 'kokoro', name: 'another_voice' }), 'skipped', 'kept for another voice is not kept')
  assert.equal(r.fetched.length, 1)
  assert.deepEqual(r.sources(), [])
})

test('with no voice, or sound the browser has not let start, a line is skipped', async () => {
  const none = await kept()
  assert.equal(await none.speaker.line(LINE, { kind: 'none', reason: 'No voice.' }), 'skipped')
  const asleep = await kept([LINE], { state: 'suspended', resumes: false })
  assert.equal(await asleep.speaker.line(LINE, KOKORO), 'skipped')
  assert.deepEqual(asleep.sources(), [])
  const deaf = await kept([LINE], { audio: false })
  assert.equal(await deaf.speaker.line(LINE, KOKORO), 'skipped')
})

test('a kept clip the browser cannot play is skipped, and fetched again the next time lines are made ready', async () => {
  let bad = true
  const r = rig({ fetch: (text) => bytes(bad ? 'not sound' : text) })
  r.speaker.prepare([LINE], KOKORO)
  await settle()
  await settle()
  assert.equal(await r.speaker.line(LINE, KOKORO), 'skipped')
  bad = false
  r.speaker.prepare([LINE], KOKORO)
  await settle()
  await settle()
  assert.equal(r.fetched.length, 2)
  const said = r.speaker.line(LINE, KOKORO)
  await settle()
  r.sources()[0].end()
  assert.equal(await said, 'said')
})

test('a line the voice server cannot make is passed over, and asked for again next time', async () => {
  let down = true
  const r = rig({ fetch: (text) => (down && text === LINE ? Promise.reject(new Error('Kokoro is not ready.')) : bytes(text)) })
  r.speaker.prepare([LINE, 'On it.'], KOKORO)
  await settle()
  await settle()
  await settle()
  assert.deepEqual(r.fetched.map((asked) => asked.text), [LINE, 'On it.'], 'the others are still fetched')
  assert.equal(await r.speaker.line(LINE, KOKORO), 'skipped')
  down = false
  r.speaker.prepare([LINE, 'On it.'], KOKORO)
  await settle()
  await settle()
  assert.deepEqual(r.fetched.map((asked) => asked.text), [LINE, 'On it.', LINE])
})

test('one line at a time: a second line while one is in the air is skipped', async () => {
  const r = await kept([LINE, 'On it.'])
  const first = r.speaker.line(LINE, KOKORO)
  await settle()
  assert.equal(await r.speaker.line('On it.', KOKORO), 'skipped')
  assert.equal(r.sources().length, 1)
  assert.equal(r.sources()[0].stopped, false)
  r.sources()[0].end()
  assert.equal(await first, 'said')
})

test('no line is said while an answer is being said or made ready', async () => {
  const r = await kept([LINE], { fetch: (text) => (text === LINE ? bytes(text) : never()) })
  const answer = r.speaker.say('The answer.', KOKORO) // still being fetched
  await settle()
  assert.equal(await r.speaker.line(LINE, KOKORO), 'skipped')
  assert.deepEqual(r.sources(), [])
  r.speaker.stop()
  assert.equal(await answer, 'stopped')
})

test('an answer does not cut a line: it is made ready meanwhile and starts when the line has ended', async () => {
  const r = await kept()
  const line = r.speaker.line(LINE, KOKORO)
  await settle()
  const answer = r.speaker.say('The answer.', KOKORO)
  await settle()
  assert.equal(r.sources()[0].stopped, false, 'the line plays on')
  assert.deepEqual(r.fetched.map((asked) => asked.text), [LINE, 'The answer.'], 'the answer is fetched while the line plays')
  assert.equal(r.sources().length, 1, 'and is not played over it')
  r.sources()[0].end()
  assert.equal(await line, 'said')
  await settle()
  assert.deepEqual([r.sources()[1].buffer, r.sources()[1].started], [{ clip: 'The answer.' }, true])
  r.sources()[1].end()
  assert.equal(await answer, 'finished')
})

test('stopping cuts a line at once, and the answer that was waiting for it', async () => {
  const r = await kept()
  const line = r.speaker.line(LINE, KOKORO)
  await settle()
  const answer = r.speaker.say('The answer.', KOKORO)
  await settle()
  r.speaker.stop()
  assert.equal(r.sources()[0].stopped, true)
  assert.equal(await line, 'stopped')
  assert.equal(await answer, 'stopped')
  await settle()
  assert.equal(r.sources().length, 1, 'the answer never sounds')
  assert.equal(r.levels.at(-1), 0)
})

test('stopping only the answer leaves a line to finish', async () => {
  const r = await kept()
  const line = r.speaker.line(LINE, KOKORO)
  await settle()
  const answer = r.speaker.say('The answer.', KOKORO)
  await settle()
  r.speaker.stopAnswer()
  assert.equal(await answer, 'stopped')
  assert.equal(r.sources()[0].stopped, false)
  r.sources()[0].end()
  assert.equal(await line, 'said')
  await settle()
  assert.equal(r.sources().length, 1)
})

test('stopping only the answer cuts an answer that is being said', async () => {
  const r = rig()
  const answer = r.speaker.say('The answer.', KOKORO)
  await settle()
  r.speaker.stopAnswer()
  assert.equal(r.sources()[0].stopped, true)
  assert.equal(await answer, 'stopped')
})

test('after an answer, lines are said again', async () => {
  const r = await kept()
  const answer = r.speaker.say('The answer.', KOKORO)
  await settle()
  r.sources()[0].end()
  await answer
  const line = r.speaker.line(LINE, KOKORO)
  await settle()
  r.sources()[1].end()
  assert.equal(await line, 'said')
})

test('the Mac’s own voice says a line with nothing kept, and an answer waits for it too', async () => {
  const r = rig()
  const line = r.speaker.line(LINE, SAMANTHA)
  await settle()
  assert.deepEqual([r.spoken[0].text, r.spoken[0].voice?.name], [LINE, 'Samantha'])
  const answer = r.speaker.say('The answer.', SAMANTHA)
  await settle()
  assert.equal(r.spoken.length, 1, 'the answer waits')
  assert.equal(r.cancels(), 0, 'and cuts nothing')
  r.spoken[0].onend!()
  assert.equal(await line, 'said')
  await settle()
  assert.equal(r.spoken[1].text, 'The answer.')
  r.spoken[1].onend!()
  assert.equal(await answer, 'finished')
  assert.deepEqual(r.fetched, [])
})

test('a line the Mac’s own voice cannot say is skipped, not reported', async () => {
  const r = rig()
  const line = r.speaker.line(LINE, SAMANTHA)
  await settle()
  r.spoken[0].onerror!({ error: 'synthesis-failed' })
  assert.equal(await line, 'skipped')
  assert.equal(await rig({ synth: false }).speaker.line(LINE, SAMANTHA), 'skipped')
})

test('the heard note plays on the speaker’s audio like the other cues', async () => {
  const r = rig()
  const toned = r.speaker.tone('heard')
  const notes = r.contexts[0].notes
  assert.deepEqual(notes.map((note) => note.frequency.value), [587])
  notes[0].onended?.()
  assert.equal(await over(toned), true)
})

test('after the speaker is put away no line is said, and lines on their way are given up', async () => {
  const r = rig({ fetch: never })
  r.speaker.prepare([LINE], KOKORO)
  await settle()
  r.speaker.dispose()
  assert.equal(r.fetched[0].signal.aborted, true)
  assert.equal(await r.speaker.line(LINE, KOKORO), 'skipped')
  assert.equal(await r.speaker.line(LINE, SAMANTHA), 'skipped')
})

test('a line whose end the browser never reports is given up on, and the answer behind it is said', async () => {
  const r = await kept()
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const line = r.speaker.line(LINE, KOKORO)
  await settle()
  const answer = r.speaker.say('The answer.', KOKORO)
  await settle()
  mock.timers.tick(LINE_MOST - 1)
  await settle()
  assert.equal(r.sources().length, 1, 'until then the answer waits')
  mock.timers.tick(1)
  assert.equal(await line, 'stopped')
  await settle()
  assert.deepEqual([r.sources()[1].buffer, r.sources()[1].started], [{ clip: 'The answer.' }, true])
  r.sources()[1].end()
  assert.equal(await answer, 'finished')
})

test('the Mac’s own voice is given up on in the same way, so an answer never waits long for a line', async () => {
  const r = rig()
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const line = r.speaker.line(LINE, SAMANTHA)
  await settle()
  const answer = r.speaker.say('The answer.', SAMANTHA)
  await settle()
  mock.timers.tick(LINE_MOST)
  assert.equal(await line, 'stopped')
  await settle()
  assert.equal(r.spoken.at(-1)?.text, 'The answer.')
  r.spoken.at(-1)!.onend!()
  assert.equal(await answer, 'finished')
})

test('a line that ends in time is not touched by the limit', async () => {
  const r = await kept()
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const line = r.speaker.line(LINE, KOKORO)
  await settle()
  r.sources()[0].end()
  assert.equal(await line, 'said')
  mock.timers.tick(LINE_MOST * 2)
  const again = r.speaker.line(LINE, KOKORO)
  await settle()
  assert.equal(r.sources()[1].stopped, false)
  r.sources()[1].end()
  assert.equal(await again, 'said')
})
