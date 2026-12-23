import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api'
import type { ServerStatus } from '../lib/types'
import { ALL_LINES } from '../lib/voice/lines'
import { createSpeaker, type Speaker } from '../lib/voice/speaker'
import type { Tone } from '../lib/voice/tones'
import { chooseVoice, readReplies, writeReplies, type SystemVoice } from '../lib/voice/voices'
import { speechFailed } from '../lib/voice/wording'

type Options = {
  voice: ServerStatus | undefined // the voice server's entry in /health; undefined while it can't be checked
  onLevel: (level: number) => void // how loud Axiom's voice is, 0 to 1, while it speaks; 0 once it stops
  onError: (message: string) => void // an answer could not be said; heard once for that answer
}

/** The browser's own storage, or nothing where it is not allowed (a private window, blocked cookies). */
function storage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** The voices the browser can speak with by itself. */
function ownVoices(): SystemVoice[] {
  try {
    return (window.speechSynthesis?.getVoices() ?? []).map((voice) => ({ name: voice.name, lang: voice.lang, localService: voice.localService, default: voice.default, voiceURI: voice.voiceURI }))
  } catch {
    return []
  }
}

const sameVoices = (a: SystemVoice[], b: SystemVoice[]) => a.length === b.length && a.every((voice, index) => voice.voiceURI === b[index].voiceURI && voice.default === b[index].default)

/**
 * Axiom's voice: the "voice replies" switch, which voice answers, and saying an answer aloud.
 * `replies` is the switch, remembered in the browser. `choice` is the voice that would answer:
 * Kokoro on the voice server, else this Mac's own English voice, else none, with the reason.
 * say(text) says it and resolves when it has finished, was stopped, or failed; it never throws,
 * and a failure reaches onError once. `speaking` is true from say() until then.
 * prime() goes in the click on Voice: browsers let sound start only from a click.
 * tone(kind) plays one of the cues of voice.
 * line(text) says one of the short lines Axiom has for while it works (lib/voice/lines.ts). It
 * resolves when the line has ended, was cut, or was skipped; nothing about it is ever reported.
 * With Kokoro the lines are kept ready ahead of time, so that each is said at once.
 * stop() cuts everything Axiom is saying; stopAnswer() leaves a line to finish.
 */
export function useSpeaker({ voice, onLevel, onError }: Options) {
  const [speaking, setSpeaking] = useState(false)
  const [replies, setRepliesState] = useState(() => readReplies(storage()))
  const [systemVoices, setSystemVoices] = useState(ownVoices)
  const choice = useMemo(() => chooseVoice(voice, systemVoices), [voice, systemVoices])
  const latest = useRef({ choice, replies, onLevel, onError })
  latest.current = { choice, replies, onLevel, onError }
  const made = useRef<Speaker | null>(null)
  const answers = useRef(0) // counts answers, so an older one ending does not end "speaking" for a newer one

  // Made on first use, and made again if the page's effects are torn down and set up once more.
  const speaker = useCallback(() => {
    made.current ??= createSpeaker({ fetchSpeech: api.speak, onLevel: (level) => latest.current.onLevel(level) })
    return made.current
  }, [])

  useEffect(() => {
    // Chrome fills in its list of voices a moment after the page loads.
    const synth = window.speechSynthesis
    if (!synth || typeof synth.addEventListener !== 'function') return
    const update = () => setSystemVoices((known) => {
      const now = ownVoices()
      return sameVoices(known, now) ? known : now
    })
    synth.addEventListener('voiceschanged', update)
    update()
    return () => synth.removeEventListener('voiceschanged', update)
  }, [])

  useEffect(() => () => {
    made.current?.dispose()
    made.current = null
  }, [])

  const stop = useCallback(() => made.current?.stop(), [])
  const stopAnswer = useCallback(() => made.current?.stopAnswer(), [])
  /** A short cue; resolves when it is over, and at once where the browser has no sound running. */
  const tone = useCallback((kind: Tone) => speaker().tone(kind), [speaker])

  /** Has Kokoro's lines fetched, whichever are not kept yet. Nothing is fetched for any other voice. */
  const keepLines = useCallback(() => {
    const { replies: on, choice: voiceNow } = latest.current
    if (on && voiceNow.kind === 'kokoro') speaker().prepare(ALL_LINES, voiceNow)
  }, [speaker])
  // As soon as Kokoro is the voice, and again when the voice changes: long before the first line is needed.
  const voiceName = choice.kind === 'none' ? '' : choice.name
  useEffect(keepLines, [keepLines, replies, choice.kind, voiceName])

  const prime = useCallback(() => {
    if (!latest.current.replies) return
    speaker().prime()
    keepLines() // any that could not be fetched before are asked for again
  }, [speaker, keepLines])

  const line = useCallback(async (text: string): Promise<'said' | 'skipped' | 'stopped'> => {
    const { replies: on, choice: voiceNow } = latest.current
    if (!on) return 'skipped'
    try {
      return await speaker().line(text, voiceNow)
    } catch {
      return 'skipped'
    }
  }, [speaker])

  const say = useCallback(async (text: string): Promise<'finished' | 'stopped' | 'failed'> => {
    const { replies: on, choice: voiceNow } = latest.current
    if (!on) return 'stopped' // switched off since the message was sent
    if (voiceNow.kind === 'none') {
      latest.current.onError(speechFailed(voiceNow.reason))
      return 'failed'
    }
    const mine = ++answers.current
    setSpeaking(true)
    try {
      return await speaker().say(text, voiceNow)
    } catch (error) {
      latest.current.onError(speechFailed(error instanceof Error ? error.message : ''))
      return 'failed'
    } finally {
      if (answers.current === mine) setSpeaking(false)
    }
  }, [speaker])

  const setReplies = useCallback((on: boolean) => {
    writeReplies(storage(), on)
    setRepliesState(on)
    if (!on) made.current?.stop() // switching voice replies off silences Axiom at once
  }, [])

  return { speaking, replies, setReplies, choice, prime, say, line, stop, stopAnswer, tone }
}
