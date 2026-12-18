// Which voice Axiom answers with, and whether it answers aloud at all. No React and no DOM in
// here, so it can be tested with plain Node (see frontend/tests).
//
// Kokoro, on the voice server, is the voice. When it can't be used, the Mac's own voice stands
// in if the browser has an English one that runs on the Mac itself. Otherwise Axiom is silent.
import type { ServerStatus } from '../types'

/** One of the browser's voices, as `speechSynthesis.getVoices()` lists them. */
export type SystemVoice = { name: string; lang: string; localService: boolean; default: boolean; voiceURI: string }

/** The voice that answers. `reason` says why Kokoro is not the one. */
export type VoiceChoice =
  | { kind: 'kokoro'; name: string }
  | { kind: 'system'; name: string; voiceURI: string; reason: string }
  | { kind: 'none'; reason: string }

/** Why Kokoro can't be used, as a sentence. `voice` is the voice server's entry in /health. */
function whyNotKokoro(voice: ServerStatus | undefined): string {
  if (!voice) return 'The voice server can’t be checked right now.'
  if (!voice.up) return 'The voice server is offline.'
  // A voice server from before it could speak says nothing about speech.
  if (!voice.speech) return 'The voice server needs restarting from the updated code before it can speak.'
  return voice.speech.detail || 'Kokoro is not ready on the voice server.'
}

/**
 * Picks the voice: Kokoro when the voice server says it can speak; else the Mac's own English
 * voice, the default one if it qualifies and otherwise the first that does; else none. A voice
 * that is not English, or that is spoken by a service and not by the Mac, is never chosen.
 */
export function chooseVoice(voice: ServerStatus | undefined, systemVoices: readonly SystemVoice[]): VoiceChoice {
  if (voice?.up && voice.speech?.ready) return { kind: 'kokoro', name: voice.speech.voice || 'Kokoro' }
  const reason = whyNotKokoro(voice)
  const english = systemVoices.filter((own) => own.localService && /^en(?:[-_]|$)/i.test(own.lang))
  const own = english.find((candidate) => candidate.default) ?? english[0]
  return own ? { kind: 'system', name: own.name, voiceURI: own.voiceURI, reason } : { kind: 'none', reason }
}

// ---------- the Kokoro row in System status ----------

export type SpeechRow = { label: string; tone: 'positive' | 'working' | 'negative' | 'neutral'; note: string; title: string }

/** How Kokoro shows in System status: its state, and on hover the reason when it can't speak. */
export function speechRow(voice: ServerStatus | undefined): SpeechRow {
  const note = 'Axiom’s voice'
  if (!voice) return { label: 'Unknown', tone: 'neutral', note, title: 'Checking status…' }
  if (!voice.up) return { label: 'Offline', tone: 'negative', note, title: whyNotKokoro(voice) }
  if (voice.speech?.ready) {
    const name = voice.speech.voice
    return { label: 'Online', tone: 'positive', note: name ? `${note} · ${name}` : note, title: name ? `Kokoro is ready to speak with the voice ${name}.` : 'Kokoro is ready to speak.' }
  }
  const title = whyNotKokoro(voice)
  // The voice server says "Loading Kokoro…" while it loads. Any other reason means it can't speak.
  return /^loading\b/i.test(title) ? { label: 'Loading', tone: 'working', note, title } : { label: 'Unavailable', tone: 'neutral', note, title }
}

// ---------- the switch ----------

/** Where the browser remembers whether voice replies are on. */
export const REPLIES_KEY = 'axiom.voiceReplies'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Whether voice replies are on. They are, until they have been switched off. */
export function readReplies(storage: Store | undefined): boolean {
  try {
    return storage?.getItem(REPLIES_KEY) !== 'off'
  } catch {
    return true // storage that is blocked remembers nothing
  }
}

/** Remembers the switch. A browser that won't store it just forgets on reload. */
export function writeReplies(storage: Store | undefined, on: boolean): void {
  try {
    storage?.setItem(REPLIES_KEY, on ? 'on' : 'off')
  } catch {
    // Nothing to do: the switch still works for this visit.
  }
}
