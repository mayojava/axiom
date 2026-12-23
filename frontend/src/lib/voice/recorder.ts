// Records from the microphone. No React in here, and the browser is handed in, so every way a
// recording can end is tested with stand-ins (see frontend/tests/recorder.test.ts). The hook
// in hooks/useRecorder.ts shows its view in the page.
//
// A recording ends in one of three ways. Sent: you clicked Stop, you paused and the countdown
// ran out, or it reached the time limit. Kept: it was ended without sending, and it has your
// voice in it (or there was no level meter to tell), so its words are for the message box.
// Dropped: it was ended and the meter heard no voice, or it was cancelled; it goes nowhere.
//
// Each recording keeps its own microphone, level meter, timer and fate. A recording that the
// browser finishes late can therefore not touch the one that was started after it.
import { canWatchLevel, watchLevel } from '../core/meter'
import { encodeWav, toMono16k } from '../wav'
import { hear, NOTHING_HEARD, nothingSaid, PAUSE, secondsLeft, voiceIn, type PauseState } from './pause'

export type RecorderState = 'idle' | 'recording' | 'processing'
/** What becomes of a recording that is delivered: it is sent to Axiom, or its words are kept in the message box. */
export type Fate = 'send' | 'keep'
/** What the page shows. `countdown`: whole seconds before a pause sends; null while nothing counts down. `sendsOnPause`: a pause can be heard at all. */
export type RecorderView = { state: RecorderState; seconds: number; countdown: number | null; sendsOnPause: boolean }

export const MAX_SECONDS = 120 // stop automatically, so a forgotten recording doesn't run forever
const SHORTEST = 0.3 // seconds; less than this is a slip of the finger
const CLOCK = 250 // ms between looks at the clock

export type RecorderParts = {
  onView(view: RecorderView): void
  /** A recording, as a 16 kHz mono WAV, and what is to become of it. */
  onRecorded(wav: Blob, fate: Fate): void
  onError(message: string): void
  /** How loud the microphone is, 0 to 1, about twenty times a second while recording; 0 once it stops. */
  onLevel?(level: number): void
  /** Heard once in a recording started with `silenceMs`, when that long has passed with no voice in it. */
  onSilence?(): void
}

/** The parts of the browser a recording needs. */
export type RecorderBrowser = {
  getStream?: () => Promise<MediaStream>
  Recorder?: typeof MediaRecorder
  watch: typeof watchLevel
  canWatch: boolean
  /** The recording as a 16 kHz mono WAV. Throws, in words for the user, when it can't be used. */
  encode(recording: Blob): Promise<Blob>
  now(): number // milliseconds, on a clock that only goes forward
  visible(): boolean
}

function theBrowser(): RecorderBrowser {
  const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices
  return {
    getStream: devices?.getUserMedia ? () => devices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }) : undefined,
    Recorder: typeof MediaRecorder === 'undefined' ? undefined : MediaRecorder,
    watch: watchLevel,
    canWatch: canWatchLevel(),
    encode: async (recording) => {
      if (recording.size === 0) throw new Error('Nothing was recorded.')
      const samples = await toMono16k(recording)
      if (samples.length < 16000 * SHORTEST) throw new Error('That was too short. Hold on a moment longer.')
      return encodeWav(samples)
    },
    now: () => performance.now(),
    visible: () => document.visibilityState === 'visible',
  }
}

export type Recorder = {
  /**
   * Asks for the microphone and records. With `silenceMs`, onSilence is heard once if that long
   * goes by with no voice. A start while one is under way does nothing.
   */
  start(options?: { silenceMs?: number }): Promise<void>
  /** Stops and sends: the recording arrives through onRecorded as 'send'. */
  stop(): void
  /** Stops without sending: the recording arrives as 'keep' if it has your voice in it, and is dropped if not. */
  end(): void
  /** Stops and throws the recording away. */
  cancel(): void
  /** A recording that was sent and has not arrived yet arrives as 'keep' instead: its words are no longer to be sent. */
  hold(): void
  /** The microphone is open, or the browser is being asked for it. */
  live(): boolean
  /** A recording has been ended and is on its way: it has not arrived through onRecorded yet. */
  pending(): boolean
  /** Lets go of everything. The recorder records nothing after this. */
  dispose(): void
}

type Take = {
  rec: MediaRecorder
  stream: MediaStream
  chunks: Blob[]
  fate: Fate | 'drop' | null // null until someone ends it
  memory: PauseState // what the pause detector remembers of this recording
  began: number // when it started, by the browser's clock
  metered: boolean // it has had a level reading
  silent: boolean // its silence has been reported
  stopLevel: (() => void) | null
  timer: ReturnType<typeof setInterval> | undefined
  released: boolean
}

export function createRecorder(parts: RecorderParts, browser: RecorderBrowser = theBrowser()): Recorder {
  let view: RecorderView = { state: 'idle', seconds: 0, countdown: null, sendsOnPause: browser.canWatch }
  let take: Take | null = null // the recording under way
  const ending = new Set<Take>() // recordings that have been ended and have not arrived, or been dropped, yet
  let asked = 0 // counts requests for the microphone, so one that was called off knows it when the browser answers
  let waiting = false // asked for the microphone, no answer yet
  let disposed = false

  const show = (change: Partial<RecorderView>) => {
    const next = { ...view, ...change }
    if (next.state === view.state && next.seconds === view.seconds && next.countdown === view.countdown && next.sendsOnPause === view.sendsOnPause) return
    view = next
    if (!disposed) parts.onView(view)
  }
  const pending = () => [...ending].some((one) => one.fate !== 'drop')
  // A recording that is on its way shows as being worked on from the moment it is ended, so the
  // page never reads "idle" in between.
  const showState = () => show({ state: take ? 'recording' : pending() ? 'processing' : 'idle' })
  const letGo = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop())

  const release = (one: Take) => {
    if (one.released) return
    one.released = true
    clearInterval(one.timer)
    one.stopLevel?.() // the last level it reports is 0
    letGo(one.stream)
  }

  /**
   * Ends the recording under way. From here it is no longer the one under way, so a new one
   * can start at once; the browser finishes this one in its own time.
   */
  const endTake = (one: Take, fate: Fate | 'drop') => {
    if (one.rec.state !== 'recording') return
    one.fate = fate
    ending.add(one)
    if (take === one) take = null
    show({ countdown: null })
    showState()
    one.rec.stop() // → onstop → finish
  }

  /** The browser has finished a recording: deliver it, or not, as its fate says. */
  const finish = async (one: Take) => {
    const recording = new Blob(one.chunks, { type: one.rec.mimeType })
    release(one)
    if (take === one) {
      take = null // the browser stopped it by itself
      show({ countdown: null })
    }
    one.fate ??= 'send' // nobody threw it away
    if (one.fate === 'drop' || disposed) {
      ending.delete(one)
      return showState()
    }
    ending.add(one)
    showState()
    try {
      const wav = await browser.encode(recording)
      // Asked again: it may have been held back while its file was being made.
      if (!disposed) parts.onRecorded(wav, one.fate === 'keep' ? 'keep' : 'send')
    } catch (error) {
      if (!disposed) parts.onError(error instanceof Error ? error.message : 'Couldn’t process the recording.')
    } finally {
      ending.delete(one)
      showState()
    }
  }

  /** Ends the recording under way with this fate, and calls off a microphone that is still being asked for. */
  const close = (fateOf: (one: Take) => Fate | 'drop') => {
    if (waiting) {
      asked++
      waiting = false
    }
    if (take) endTake(take, fateOf(take))
  }

  const start = async ({ silenceMs }: { silenceMs?: number } = {}) => {
    // A second press while the browser is still asking for the microphone must not start a second
    // recording: its microphone and level meter would be left running with nothing to stop them.
    if (disposed || take || waiting) return
    if (!browser.getStream || !browser.Recorder) return parts.onError('This browser can’t record audio.')

    const mine = ++asked
    waiting = true
    let stream: MediaStream
    try {
      stream = await browser.getStream()
    } catch (error) {
      if (mine === asked) waiting = false
      const name = error instanceof DOMException ? error.name : ''
      if (!disposed) {
        parts.onError(
          name === 'NotAllowedError'
            ? 'Microphone access is blocked. Allow it for this site in your browser settings.'
            : name === 'NotFoundError'
              ? 'No microphone found.'
              : 'Couldn’t start the microphone.',
        )
      }
      return
    }
    // Called off while the browser was deciding: the microphone that arrives is let go at once.
    if (mine !== asked || disposed) return letGo(stream)
    waiting = false

    let one: Take
    try {
      const rec = new browser.Recorder(stream)
      one = { rec, stream, chunks: [], fate: null, memory: NOTHING_HEARD, began: browser.now(), metered: false, silent: false, stopLevel: null, timer: undefined, released: false }
      const mineToo = one
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) mineToo.chunks.push(event.data)
      }
      rec.onstop = () => void finish(mineToo)
      rec.start()
    } catch {
      letGo(stream)
      return parts.onError('Couldn’t start the microphone.')
    }
    take = one

    const began = one.began
    const silence = () => {
      if (one.silent) return
      one.silent = true
      parts.onSilence?.()
    }
    one.stopLevel = browser.watch(stream, (level, loudness) => {
      parts.onLevel?.(level)
      if (one.rec.state !== 'recording') return // the closing report, or a reading that lands after the stop
      if (!one.metered) {
        one.metered = true
        show({ sendsOnPause: true })
      }
      const at = browser.now()
      one.memory = hear(one.memory, loudness, at, browser.visible())
      const left = secondsLeft(one.memory)
      if (left === 0) return endTake(one, 'send') // the countdown has run out
      if (take === one) show({ countdown: left })
      if (silenceMs !== undefined && nothingSaid(one.memory, began, at, silenceMs)) silence()
    })
    show({ state: 'recording', seconds: 0, countdown: null })
    one.timer = setInterval(() => {
      if (one.rec.state !== 'recording') return
      const passed = browser.now() - began
      if (take === one) show({ seconds: Math.floor(passed / 1000) })
      if (!one.metered) {
        // No reading in all this time: the meter is not working, so a pause cannot be heard,
        // and whether anyone spoke can only be told by the clock.
        if (passed >= PAUSE.quietMs) show({ sendsOnPause: false })
        if (silenceMs !== undefined && passed >= silenceMs) silence()
      }
      if (passed >= MAX_SECONDS * 1000) endTake(one, 'send')
    }, CLOCK)
  }

  return {
    start,
    stop: () => {
      if (take) endTake(take, 'send')
    },
    end: () =>
      close((one) => {
        // Too short to be made into words (it would be refused as a slip of the finger): nothing to keep.
        if (browser.now() - one.began < SHORTEST * 1000) return 'drop'
        return !one.metered || voiceIn(one.memory) ? 'keep' : 'drop'
      }),
    cancel: () => close(() => 'drop'),
    hold: () => {
      for (const one of ending) if (one.fate === 'send') one.fate = 'keep'
    },
    live: () => waiting || take !== null,
    pending,
    dispose() {
      disposed = true // first, so that nothing more is shown or delivered
      close(() => 'drop')
      // Never leave the microphone on once the page has let go of the recorder.
      for (const one of take ? [take, ...ending] : ending) release(one)
      take = null
    },
  }
}
