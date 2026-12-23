// What the page says about voice: the buttons, the hint, the placeholder and the status line.
// No React and no DOM in here, so it can be tested with plain Node (see frontend/tests).
//
// Two things decide the words. `sendsOnPause`: the recorder is getting level readings, so a
// pause will send the recording; without them, Stop is the only way to send. `countdown`: the
// whole seconds left before a pause sends it, or null while nothing is counting down.
import type { VoiceState } from '../core/presence'
import { clock } from '../format'
import type { VoiceChoice } from './voices'

/** What the voice button reads. While Axiom speaks, a click on it stops the speech and opens the microphone. */
export function voiceLabel(state: VoiceState, seconds: number, countdown: number | null, speaking = false): string {
  if (state === 'idle') return speaking ? 'Interrupt' : 'Voice'
  if (state !== 'recording') return 'Transcribing…'
  return countdown === null ? `Stop · ${clock(seconds)}` : `Sending in ${countdown}…`
}

/**
 * The end of the hint under the composer. With voice at rest it says how a voice message gets
 * sent. While voice is doing something it says what Esc does about it: `talking` is a voice
 * conversation, in which the microphone opens again after each answer.
 */
export function voiceHint(sendsOnPause: boolean, speaking = false, state: VoiceState = 'idle', talking = false): string {
  if (talking) return 'Esc ends the voice conversation'
  if (state !== 'idle') return 'Esc stops without sending'
  if (speaking) return 'Esc stops Axiom speaking'
  return sendsOnPause ? 'Voice sends when you pause' : 'Voice records until you click Stop'
}

/** The End button: what it shows, what a screen reader calls it, and its tooltip. */
export const END_NAME = 'End'
export const END_LABEL = 'End voice'
export const END_TITLE = 'End voice here. Nothing more is sent: words you have not sent yet go into the message box.'

/** The composer's placeholder while recording. */
export function listeningPlaceholder(sendsOnPause: boolean): string {
  return sendsOnPause ? 'Listening… I’ll send when you pause.' : 'Listening… click Stop when you’re done.'
}

/** The line under the "Listening" status. */
export function listeningDetail(sendsOnPause: boolean, countdown: number | null): string {
  if (countdown !== null) return `Sending in ${countdown}… speak to keep going.`
  return sendsOnPause ? 'I’ll send when you pause.' : 'Click Stop when you’re done.'
}

/** The speaker button's name. It is a switch, so the name stays and only its pressed state changes. */
export const REPLIES_NAME = 'Voice replies'

/** The speaker button's tooltip: which voice answers what you say, or why none does. */
export function repliesTitle(on: boolean, choice: VoiceChoice): string {
  if (!on) return 'Voice replies are off. Click to hear answers to what you say.'
  if (choice.kind === 'none') return `Voice replies are on, but there is no voice to answer with. ${choice.reason}`
  const voice = choice.kind === 'kokoro' ? `Kokoro (${choice.name}).` : `this Mac’s own voice (${choice.name}). Kokoro isn’t available: ${choice.reason}`
  return `Axiom answers aloud when you speak, with ${voice} Click to turn voice replies off.`
}

/** The line under the composer when an answer could not be said. The answer itself is on screen. */
export function speechFailed(reason: string): string {
  return reason ? `Axiom couldn’t answer aloud. ${reason}` : 'Axiom couldn’t answer aloud.'
}
