// Says text aloud: the only code in the page that makes sound.
//
// Kokoro's sentences come from the backend one at a time and are played through one audio
// context, each fetched while the one before it plays. The sound passes through a level reader
// on its way out, so the core can move with Axiom's voice as it does with yours. The Mac's own
// voice is spoken by the browser, a sentence at a time; the browser gives no sound to read
// there, so the level is held low and steady.
//
// The browser's audio and speech are handed in, so every rule here is tested with stand-ins
// (see frontend/tests/speaker.test.ts).
import { follow, loudness } from '../core/level'
import { audioClass, type AudioContextClass } from '../core/meter'
import { sayInOrder, type Player } from './queue'
import { sentences } from './say'
import { playTone, type Tone } from './tones'
import type { VoiceChoice } from './voices'

const TICK = 50 // ms between readings of Axiom's voice
const STEADY = 0.25 // the level while the Mac's own voice speaks
const WAKE = 1500 // ms the browser gets to let sound start
/** No line is this long, in ms. One that has not ended by then is given up on, so that an answer never waits behind it. */
export const LINE_MOST = 5000
const END_WAIT = 10_000 // ms, plus END_WAIT_EACH for every character: how long the Mac's own voice
const END_WAIT_EACH = 120 // gets to report that a sentence has ended, before it is given up on

/** The parts of the browser that make sound. */
export type Browser = {
  Audio?: AudioContextClass
  synth?: SpeechSynthesis
  Utterance?: typeof SpeechSynthesisUtterance
}

function theBrowser(): Browser {
  const scope: { speechSynthesis?: SpeechSynthesis; SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance } = globalThis
  return { Audio: audioClass(), synth: scope.speechSynthesis, Utterance: scope.SpeechSynthesisUtterance }
}

export type SpeakerParts = {
  /** Gets one sentence spoken by Kokoro, as WAV bytes. Rejects with the reason when it can't. */
  fetchSpeech: (text: string, signal: AbortSignal) => Promise<ArrayBuffer>
  /** Axiom's voice level, 0 to 1, about twenty times a second while it speaks; 0 when it stops. */
  onLevel: (level: number) => void
}

export type Speaker = {
  /** Wakes the browser's sound. Call it inside a click: browsers let sound start only from one. */
  prime(): void
  /**
   * Says the text with the chosen voice. Resolves 'finished' once the last word has sounded and
   * 'stopped' when it was cut short. Rejects with the reason when it can't be said; nothing
   * more is said then. Saying something new stops what was being said, but not a line: the
   * answer is made ready while the line plays, and starts when the line has ended.
   */
  say(text: string, choice: VoiceChoice): Promise<'finished' | 'stopped'>
  /**
   * Keeps these lines ready to be said at once. Only Kokoro needs it: each line not kept yet is
   * fetched from the voice server, one at a time. One that cannot be fetched is passed over,
   * and asked for again the next time. It makes no sound and reports nothing.
   */
  prepare(lines: readonly string[], choice: VoiceChoice): void
  /**
   * Says one short line while Axiom works (lib/voice/lines.ts). It is never waited for and never
   * fails: 'said' when it has sounded, 'stopped' when it was cut, and 'skipped' when it could
   * not be said right now: no voice, no kept clip, sound not started, an answer being said or
   * made ready, or another line in the air.
   */
  line(text: string, choice: VoiceChoice): Promise<'said' | 'skipped' | 'stopped'>
  /** Cuts the sound at once and gives up what was on its way: an answer, and a line. */
  stop(): void
  /** Cuts an answer and gives up what was on its way, and leaves a line to finish. */
  stopAnswer(): void
  /**
   * Plays a short cue and resolves when it is over. It is not Axiom's voice: it does not stop
   * what is being said, stop() does not cut it, and the level does not move with it. Where
   * the browser has no sound running there is no cue, and it resolves at once. It never rejects.
   */
  tone(kind: Tone): Promise<void>
  /** Stops, and gives the browser its audio back. The speaker says nothing after this. */
  dispose(): void
}

type Sound = { context: AudioContext; analyser: AnalyserNode }

/** WAV bytes as sound the context can play. */
function decode(context: AudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    const failed = () => reject(new Error('The browser could not play the sound the voice server sent.'))
    try {
      // The callback form works in every browser. Newer ones also return a promise, and that
      // one must not be left to fail unheard.
      const also = context.decodeAudioData(bytes, resolve, failed) as Promise<AudioBuffer> | undefined
      also?.catch(() => {})
    } catch {
      failed()
    }
  })
}

export function createSpeaker({ fetchSpeech, onLevel }: SpeakerParts, browser: Browser = theBrowser()): Speaker {
  let sound: Sound | undefined // the one audio context, made on first use
  let meter: ReturnType<typeof setInterval> | undefined
  let current: AbortController | undefined // what is being said now
  let held: SpeechSynthesisUtterance | undefined // kept, or some browsers drop it before it ends
  let aside: { cut: AbortController; ended: Promise<void> } | undefined // the line in the air
  // The lines kept ready, by voice and text: as the voice server sent them, then as sound once played.
  const kept = new Map<string, { bytes: ArrayBuffer; clip?: AudioBuffer }>()
  const keyOf = (voice: string, text: string) => `${voice}\n${text}`
  let keeping: Promise<void> = Promise.resolve() // the fetches, one after another
  const away = new AbortController() // gives up the fetches when the speaker is put away
  let disposed = false

  const report = (level: number) => {
    try {
      onLevel(level)
    } catch {
      // A listener that breaks must not take the speech down with it.
    }
  }

  const audio = (): Sound | undefined => {
    if (!sound && browser.Audio && !disposed) {
      try {
        const context = new browser.Audio()
        const analyser = context.createAnalyser()
        analyser.fftSize = 1024
        analyser.connect(context.destination) // everything Axiom says goes through the reader to the loudspeaker
        sound = { context, analyser }
      } catch {
        sound = undefined
      }
    }
    return sound
  }

  /** The audio, running. Rejects in plain words when the browser has none or won't start it. */
  const awake = async (): Promise<Sound> => {
    const made = audio()
    if (!made) throw new Error('This browser can’t play Axiom’s voice.')
    const running = () => made.context.state === 'running' // asked afresh each time: it changes while we wait
    if (!running()) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const waited = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, WAKE)
      })
      await Promise.race([made.context.resume().catch(() => {}), waited])
      clearTimeout(timer)
      if (!running()) throw new Error('The browser is not letting Axiom play sound yet. Click Voice and speak again.')
    }
    return made
  }

  const watch = (analyser: AnalyserNode) => {
    const samples = new Float32Array(analyser.fftSize)
    let shown = 0
    clearInterval(meter)
    meter = setInterval(() => {
      try {
        analyser.getFloatTimeDomainData(samples)
      } catch {
        return // a reading that fails is skipped; the next one may work
      }
      shown = follow(shown, loudness(samples), TICK / 1000)
      report(shown)
    }, TICK)
  }

  const quiet = () => {
    clearInterval(meter)
    meter = undefined
    report(0)
  }

  const kokoro = ({ context, analyser }: Sound): Player<AudioBuffer> => ({
    fetch: async (text, signal) => decode(context, await fetchSpeech(text, signal)),
    play: (clip, signal) =>
      new Promise<void>((resolve) => {
        const source = context.createBufferSource()
        source.buffer = clip
        source.connect(analyser)
        let over = false
        const end = () => {
          if (over) return
          over = true
          signal.removeEventListener('abort', cut)
          try {
            source.disconnect()
          } catch {
            // already gone
          }
          resolve()
        }
        const cut = () => {
          try {
            source.stop()
          } catch {
            // it had not started
          }
          end()
        }
        source.onended = end
        signal.addEventListener('abort', cut, { once: true })
        if (signal.aborted) return cut()
        source.start()
      }),
  })

  const own = (synth: SpeechSynthesis, Utterance: typeof SpeechSynthesisUtterance, voiceURI: string): Player<string> => ({
    fetch: async (text) => text,
    play: (text, signal) =>
      new Promise<void>((resolve, reject) => {
        const utterance = new Utterance(text)
        const voice = synth.getVoices().find((candidate) => candidate.voiceURI === voiceURI)
        if (voice) {
          utterance.voice = voice
          utterance.lang = voice.lang
        }
        let timer: ReturnType<typeof setTimeout> | undefined
        let over = false
        const finish = (error?: Error) => {
          if (over) return
          over = true
          clearTimeout(timer)
          signal.removeEventListener('abort', cut)
          if (held === utterance) held = undefined
          if (error) reject(error)
          else resolve()
        }
        const cut = () => {
          finish() // first, so that the browser's report of the cut is not taken for a failure
          synth.cancel()
        }
        utterance.onend = () => finish()
        utterance.onerror = (event) => finish(new Error(`This Mac’s own voice could not speak (${event.error}).`))
        // The end is known only from the browser's report. One that never comes is not guessed at.
        timer = setTimeout(() => {
          finish(new Error('This Mac’s own voice did not say when it had finished.'))
          synth.cancel()
        }, END_WAIT + END_WAIT_EACH * text.length)
        signal.addEventListener('abort', cut, { once: true })
        if (signal.aborted) return cut()
        held = utterance
        synth.speak(utterance)
      }),
  })

  const stopAnswer = () => {
    if (!current) return
    const stopped = current
    current = undefined
    stopped.abort()
    if (!aside) quiet() // a line that plays on keeps the level
  }

  const stop = () => {
    const line = aside
    aside = undefined
    line?.cut.abort()
    if (current) stopAnswer()
    else if (line) quiet()
  }

  /** The same player, whose sound waits for a line in the air to end. Stopping does not wait. */
  const afterLine = <T>(player: Player<T>): Player<T> => ({
    fetch: player.fetch,
    play: async (clip, signal) => {
      const line = aside
      if (line && !signal.aborted) {
        await Promise.race([line.ended, new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))])
      }
      if (signal.aborted) return // stopped while it waited: it never sounds
      return player.play(clip, signal)
    },
  })

  const line = async (text: string, choice: VoiceChoice): Promise<'said' | 'skipped' | 'stopped'> => {
    if (disposed || current || aside || choice.kind === 'none') return 'skipped'
    const cut = new AbortController()
    let release = () => {}
    const mine = { cut, ended: new Promise<void>((resolve) => (release = resolve)) }
    const key = choice.kind === 'kokoro' ? keyOf(choice.name, text) : ''
    // The end of a line is the browser's to report. If it never does, the clock decides.
    const limit = setTimeout(() => cut.abort(), LINE_MOST)
    try {
      if (choice.kind === 'kokoro') {
        const have = kept.get(key)
        const made = have ? audio() : undefined
        if (!have || !made || made.context.state !== 'running') return 'skipped'
        aside = mine
        // Sound is made from a copy: the browser takes the bytes it is given.
        have.clip ??= await decode(made.context, have.bytes.slice(0))
        if (cut.signal.aborted) return 'stopped'
        if (!current) watch(made.analyser)
        await kokoro(made).play(have.clip, cut.signal)
      } else {
        if (!browser.synth || !browser.Utterance) return 'skipped'
        aside = mine
        report(STEADY)
        await own(browser.synth, browser.Utterance, choice.voiceURI).play(text, cut.signal)
      }
      return cut.signal.aborted ? 'stopped' : 'said'
    } catch {
      kept.delete(key) // a clip that cannot be played is fetched afresh next time
      return cut.signal.aborted ? 'stopped' : 'skipped'
    } finally {
      clearTimeout(limit)
      if (aside === mine) {
        aside = undefined
        if (!current) quiet()
      }
      release()
    }
  }

  const prepare = (lines: readonly string[], choice: VoiceChoice) => {
    if (disposed || choice.kind !== 'kokoro') return
    const voice = choice.name
    keeping = keeping.then(async () => {
      for (const text of lines) {
        if (disposed) return
        if (kept.has(keyOf(voice, text))) continue
        try {
          kept.set(keyOf(voice, text), { bytes: await fetchSpeech(text, away.signal) })
        } catch {
          // Passed over: it is asked for again the next time lines are made ready.
        }
      }
    })
  }

  const say = async (text: string, choice: VoiceChoice): Promise<'finished' | 'stopped'> => {
    stopAnswer() // one answer at a time
    if (disposed) return 'stopped'
    const parts = sentences(text)
    if (parts.length === 0) return 'finished'
    if (choice.kind === 'none') throw new Error(choice.reason)

    const mine = new AbortController()
    current = mine
    try {
      if (choice.kind === 'kokoro') {
        const made = await awake()
        if (mine.signal.aborted) return 'stopped'
        watch(made.analyser)
        return await sayInOrder(parts, afterLine(kokoro(made)), mine.signal)
      }
      if (!browser.synth || !browser.Utterance) throw new Error('This browser can’t speak with this Mac’s own voice.')
      report(STEADY)
      return await sayInOrder(parts, afterLine(own(browser.synth, browser.Utterance, choice.voiceURI)), mine.signal)
    } catch (error) {
      mine.abort() // gives up the sentence that was on its way
      throw error instanceof Error ? error : new Error('Axiom couldn’t speak.')
    } finally {
      // Unless it was stopped or replaced meanwhile: then the level is no longer this one's to end.
      if (current === mine) {
        current = undefined
        if (!aside) quiet()
      }
    }
  }

  return {
    prime() {
      try {
        const made = audio()
        if (made && made.context.state !== 'running') made.context.resume().catch(() => {})
      } catch {
        // No sound to wake. say() explains, if Kokoro is ever asked for.
      }
    },
    say,
    prepare,
    line,
    stop,
    stopAnswer,
    tone(kind) {
      try {
        const made = audio()
        // Straight to the loudspeaker, past the level reader.
        if (made && made.context.state === 'running') return playTone(made.context, kind)
      } catch {
        // No sound to make it with.
      }
      return Promise.resolve()
    },
    dispose() {
      stop()
      disposed = true
      away.abort()
      kept.clear()
      try {
        sound?.context.close().catch(() => {})
      } catch {
        // already closed
      }
      sound = undefined
    },
  }
}
