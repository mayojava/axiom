// Reads how loud a microphone stream is, for the core to move to. This is decoration: if Web
// Audio is missing or refuses, the recording carries on and the core simply does not react.
import { follow, loudness } from './level'

const TICK = 50 // ms between readings

type AudioContextClass = typeof AudioContext

/**
 * Calls `onLevel` with a level from 0 to 1 about twenty times a second.
 * Returns a function that stops the readings and reports a final 0. Neither ever throws.
 */
export function watchLevel(stream: MediaStream, onLevel: (level: number) => void): () => void {
  let context: AudioContext | undefined
  let source: MediaStreamAudioSourceNode | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let stopped = false

  const report = (level: number) => {
    try {
      onLevel(level)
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
    const scope: { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass } = globalThis
    const Audio = scope.AudioContext ?? scope.webkitAudioContext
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
        try {
          analyser.getFloatTimeDomainData(samples)
        } catch {
          return // a reading that fails is skipped; the next one may work
        }
        shown = follow(shown, loudness(samples), TICK / 1000)
        report(shown)
      }, TICK)
    }
  } catch {
    release()
  }

  return () => {
    if (stopped) return
    stopped = true
    release()
    report(0)
  }
}
