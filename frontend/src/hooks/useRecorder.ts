import { useCallback, useEffect, useRef, useState } from 'react'
import { canWatchLevel } from '../lib/core/meter'
import { createRecorder, type Fate, type Recorder, type RecorderState, type RecorderView } from '../lib/voice/recorder'

export type { Fate, RecorderState }

type Handlers = {
  onRecorded: (wav: Blob, fate: Fate) => void // a 16 kHz mono WAV, and whether to send it or keep its words
  onError: (message: string) => void
  onLevel?: (level: number) => void // how loud the microphone is, 0 to 1, while recording; 0 once it stops
  onSilence?: () => void // a recording started with `silenceMs` has had no voice in it for that long
}

/**
 * Recording from the microphone, for the page. The rules are in lib/voice/recorder.ts; this
 * keeps what it shows in React state.
 * start() asks for the microphone and begins. A recording is sent when you call stop(), when
 * the time limit is reached, or when you pause: quiet after your voice starts a countdown, and
 * when that runs out the recording is sent just as stop() sends it. end() stops without
 * sending: the recording is kept for the message box if it has your voice in it, and dropped
 * if not. cancel() drops it. What is sent or kept arrives through onRecorded with its fate.
 * `countdown` is the whole seconds left before a pause sends the recording, and null while
 * nothing is counting down. `sendsOnPause` says whether a pause can be heard at all: that takes
 * the microphone's level readings, and without them stop() is the only way to send.
 * hold() turns a recording that was sent and has not arrived yet into one that is kept.
 * live() says, at this very moment, whether the microphone is open or being asked for, and
 * pending() whether a recording that was ended is still on its way.
 * The browser only asks for microphone permission the first time.
 */
export function useRecorder(handlers: Handlers) {
  const [view, setView] = useState<RecorderView>(() => ({ state: 'idle', seconds: 0, countdown: null, sendsOnPause: canWatchLevel() }))
  const latest = useRef(handlers)
  latest.current = handlers
  const made = useRef<Recorder | null>(null)

  // Made on first use, and made again if the page's effects are torn down and set up once more.
  const recorder = useCallback(() => {
    made.current ??= createRecorder({
      onView: setView,
      onRecorded: (wav, fate) => latest.current.onRecorded(wav, fate),
      onError: (message) => latest.current.onError(message),
      onLevel: (level) => latest.current.onLevel?.(level),
      onSilence: () => latest.current.onSilence?.(),
    })
    return made.current
  }, [])

  // Never leave the microphone on if the component goes away mid-recording.
  useEffect(() => () => {
    made.current?.dispose()
    made.current = null
  }, [])

  const start = useCallback((options?: { silenceMs?: number }) => recorder().start(options), [recorder])
  const stop = useCallback(() => made.current?.stop(), [])
  const end = useCallback(() => made.current?.end(), [])
  const cancel = useCallback(() => made.current?.cancel(), [])
  const hold = useCallback(() => made.current?.hold(), [])
  const live = useCallback(() => made.current?.live() ?? false, [])
  const pending = useCallback(() => made.current?.pending() ?? false, [])

  return { ...view, start, stop, end, cancel, hold, live, pending }
}
