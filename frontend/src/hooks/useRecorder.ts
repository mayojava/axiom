import { useCallback, useEffect, useRef, useState } from 'react'
import { canWatchLevel, watchLevel } from '../lib/core/meter'
import { hear, NOTHING_HEARD, PAUSE, secondsLeft } from '../lib/voice/pause'
import { encodeWav, toMono16k } from '../lib/wav'

export type RecorderState = 'idle' | 'recording' | 'processing'

const MAX_SECONDS = 120 // stop automatically, so a forgotten recording doesn't run forever

type Handlers = {
  onRecorded: (wav: Blob) => void // a 16 kHz mono WAV, ready to upload
  onError: (message: string) => void
  onLevel?: (level: number) => void // how loud the microphone is, 0 to 1, while recording; 0 once it stops
}

/**
 * Recording from the microphone.
 * start() asks for the mic and begins. The recording ends when you call stop(), when the time
 * limit is reached, or when you pause: quiet after your voice starts a countdown, and when that
 * runs out the recording is stopped just as stop() stops it. However it ended, it arrives
 * through onRecorded (or onError).
 * `countdown` is the whole seconds left before a pause sends the recording, and null while
 * nothing is counting down. `sendsOnPause` says whether a pause can be heard at all: that takes
 * the microphone's level readings, and without them stop() is the only way to send.
 * The browser only asks for microphone permission the first time.
 * While recording, onLevel (if given) hears how loud the microphone is about twenty times a second.
 */
export function useRecorder({ onRecorded, onError, onLevel }: Handlers) {
  const [state, setState] = useState<RecorderState>('idle')
  const [seconds, setSeconds] = useState(0)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [sendsOnPause, setSendsOnPause] = useState(canWatchLevel)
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
      setCountdown(null)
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
    // What the pause detector remembers, and whether this recording has had a level reading yet.
    // Both belong to this one recording, so the next one starts having heard nothing.
    let memory = NOTHING_HEARD
    let metered = false
    stopLevel.current = watchLevel(stream, (level, loudness) => {
      handlers.current.onLevel?.(level)
      if (rec.state !== 'recording') return // the closing report, or a reading that lands after the stop
      if (!metered) {
        metered = true
        setSendsOnPause(true)
      }
      memory = hear(memory, loudness, performance.now(), document.visibilityState === 'visible')
      const left = secondsLeft(memory)
      if (left === 0) rec.stop() // the countdown has run out → onstop → onRecorded, as with stop()
      else setCountdown(left)
    })
    setSeconds(0)
    setState('recording')
    const began = Date.now()
    timer.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - began) / 1000)
      setSeconds(elapsed)
      // No reading in all this time: the meter is not working, so a pause cannot be heard.
      if (!metered && Date.now() - began >= PAUSE.quietMs) setSendsOnPause(false)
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

  return { state, seconds, countdown, sendsOnPause, start, stop, cancel }
}
