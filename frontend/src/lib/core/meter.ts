// Reads how loud a microphone stream is, about twenty times a second. The core moves to the
// readings, and a pause in your speech is heard through them. If Web Audio is missing or
// refuses there are none: the recording carries on, the core does not react and a pause does
// not send.
import { follow, loudness } from './level'

const TICK = 50 // ms between readings

export type AudioContextClass = typeof AudioContext

/** The browser's audio context, under either of its names. */
export function audioClass(): AudioContextClass | undefined {
  const scope: { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass } = globalThis
  return scope.AudioContext ?? scope.webkitAudioContext
}

/** Whether this browser has what `watchLevel` reads the level with. */
export function canWatchLevel(): boolean {
  return audioClass() !== undefined
}

/**
 * Calls `onLevel` about twenty times a second with two numbers from 0 to 1: the level, eased
 * so that it can be shown, and how loud that one reading was.
 * Returns a function that stops the readings and reports a final 0 for both. Neither ever throws.
 */
export function watchLevel(stream: MediaStream, onLevel: (level: number, loudness: number) => void): () => void {
  let context: AudioContext | undefined
  let source: MediaStreamAudioSourceNode | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let stopped = false

  const report = (level: number, loud: number) => {
    try {
      onLevel(level, loud)
    } catch {
      // A listener that breaks must not take the recording down with it.
    }
  }

  const release = () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
    try {
      source?.disconnect()
      // Browsers allow only a handful of audio contexts at once, so each one has to be closed.
      context?.close().catch(() => {})
    } catch {
      // Already gone.
    }
    source = undefined
    context = undefined
  }

  try {
    const Audio = audioClass()
    if (Audio) {
      context = new Audio()
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      source = context.createMediaStreamSource(stream)
      source.connect(analyser) // and no further, so the microphone is never played back
      if (context.state === 'suspended') context.resume().catch(() => {})

      const samples = new Float32Array(analyser.fftSize)
      let shown = 0
      timer = setInterval(() => {
        if (stopped) return
        // Audio the browser has not started reads as silence, which would pass for a quiet
        // room. Those are not readings, so nothing is reported until it runs.
        if (context?.state !== 'running') return
        try {
          analyser.getFloatTimeDomainData(samples)
        } catch {
          return // a reading that fails is skipped; the next one may work
        }
        const loud = loudness(samples)
        shown = follow(shown, loud, TICK / 1000)
        report(shown, loud)
      }, TICK)
    }
  } catch {
    release()
  }

  return () => {
    if (stopped) return
    stopped = true
    release()
    report(0, 0)
  }
}
