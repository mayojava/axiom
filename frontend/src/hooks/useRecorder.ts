import { useCallback, useEffect, useRef, useState } from 'react'
import { watchLevel } from '../lib/core/meter'
import { encodeWav, toMono16k } from '../lib/wav'

export type RecorderState = 'idle' | 'recording' | 'processing'

const MAX_SECONDS = 120 // stop automatically, so a forgotten recording doesn't run forever

type Handlers = {
  onRecorded: (wav: Blob) => void // a 16 kHz mono WAV, ready to upload
  onError: (message: string) => void
  onLevel?: (level: number) => void // how loud the microphone is, 0 to 1, while recording; 0 once it stops
}

/**
 * Push-to-talk recording from the microphone.
 * start() asks for the mic and begins; stop() ends it. Every finished recording, whether
 * stopped by you or by the time limit, arrives through onRecorded (or onError).
 * The browser only asks for microphone permission the first time.
 * While recording, onLevel (if given) hears how loud the microphone is about twenty times a second.
 */
export function useRecorder({ onRecorded, onError, onLevel }: Handlers) {
  const [state, setState] = useState<RecorderState>('idle')
  const [seconds, setSeconds] = useState(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const discard = useRef(false)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const stopLevel = useRef<(() => void) | null>(null)
  const starting = useRef(false) // asked for the microphone, no answer yet
  const handlers = useRef({ onRecorded, onError, onLevel })
  handlers.current = { onRecorded, onError, onLevel }

  const releaseMic = () => {
    clearInterval(timer.current)
    stopLevel.current?.() // the last level it reports is 0
    stopLevel.current = null
    recorder.current?.stream.getTracks().forEach((track) => track.stop())
    recorder.current = null
  }

  // Never leave the microphone on if the component goes away mid-recording.
  useEffect(() => () => {
    discard.current = true
    if (recorder.current?.state === 'recording') recorder.current.stop()
    releaseMic()
  }, [])

  const start = useCallback(async () => {
    // A second press while the browser is still asking for the microphone must not start a second
    // recording: its microphone and level meter would be left running with nothing to stop them.
    if (recorder.current || starting.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      handlers.current.onError('This browser can’t record audio.')
      return
    }
    let stream: MediaStream
    starting.current = true
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ''
      handlers.current.onError(
        name === 'NotAllowedError'
          ? 'Microphone access is blocked. Allow it for this site in your browser settings.'
          : name === 'NotFoundError'
            ? 'No microphone found.'
            : 'Couldn’t start the microphone.',
      )
      return
    } finally {
      // From here to `recorder.current = rec` nothing waits, so the recorder is the guard again
      // before another press can arrive.
      starting.current = false
    }

    chunks.current = []
    discard.current = false
    const rec = new MediaRecorder(stream)
    rec.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.current.push(event.data)
    }
    rec.onstop = async () => {
      const recording = new Blob(chunks.current, { type: rec.mimeType })
      releaseMic()
      if (discard.current) {
        setState('idle')
        return
      }
      setState('processing')
      try {
        if (recording.size === 0) throw new Error('Nothing was recorded.')
        const samples = await toMono16k(recording)
        if (samples.length < 16000 * 0.3) throw new Error('That was too short. Hold on a moment longer.')
        handlers.current.onRecorded(encodeWav(samples))
      } catch (error) {
        handlers.current.onError(error instanceof Error ? error.message : 'Couldn’t process the recording.')
      } finally {
        setState('idle')
      }
    }

    recorder.current = rec
    rec.start()
    if (handlers.current.onLevel) stopLevel.current = watchLevel(stream, (level) => handlers.current.onLevel?.(level))
    setSeconds(0)
    setState('recording')
    const began = Date.now()
    timer.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - began) / 1000)
      setSeconds(elapsed)
      if (elapsed >= MAX_SECONDS && rec.state === 'recording') rec.stop() // → onstop → onRecorded
    }, 250)
  }, [])

  /** Stop recording; the result arrives through onRecorded. */
  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }, [])

  /** Stop and throw the recording away. */
  const cancel = useCallback(() => {
    discard.current = true
    if (recorder.current?.state === 'recording') recorder.current.stop()
    else releaseMic()
  }, [])

  return { state, seconds, start, stop, cancel }
}
