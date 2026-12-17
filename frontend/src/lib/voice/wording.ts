// What the page says about voice input: the button, the hint, the placeholder and the status line.
// No React and no DOM in here, so it can be tested with plain Node (see frontend/tests).
//
// Two things decide the words. `sendsOnPause`: the recorder is getting level readings, so a
// pause will send the recording; without them, Stop is the only way to send. `countdown`: the
// whole seconds left before a pause sends it, or null while nothing is counting down.
import type { VoiceState } from '../core/presence'
import { clock } from '../format'

/** What the voice button reads. */
export function voiceLabel(state: VoiceState, seconds: number, countdown: number | null): string {
  if (state === 'idle') return 'Voice'
  if (state !== 'recording') return 'Transcribing…'
  return countdown === null ? `Stop · ${clock(seconds)}` : `Sending in ${countdown}…`
}

/** The end of the hint under the composer. */
export function voiceHint(sendsOnPause: boolean): string {
  return sendsOnPause ? 'Voice sends when you pause' : 'Voice records until you click Stop'
}

/** The composer's placeholder while recording. */
export function listeningPlaceholder(sendsOnPause: boolean): string {
  return sendsOnPause ? 'Listening… I’ll send when you pause.' : 'Listening… click Stop when you’re done.'
}

/** The line under the "Listening" status. */
export function listeningDetail(sendsOnPause: boolean, countdown: number | null): string {
  if (countdown !== null) return `Sending in ${countdown}… speak to keep going.`
  return sendsOnPause ? 'I’ll send when you pause.' : 'Click Stop when you’re done.'
}
