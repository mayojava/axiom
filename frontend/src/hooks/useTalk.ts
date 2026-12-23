import { useCallback, useRef, useState } from 'react'
import { decide, NO_TALK, voiceBusy, type Action, type Facts, type Talk, type TalkEvent } from '../lib/voice/talk'

/**
 * The voice conversation, for the page. The rules are in lib/voice/talk.ts. This keeps where
 * the conversation stands, and when something happens it asks the rules what is next and
 * carries that out, one action after another, through `act`.
 * `facts` is asked at the moment of each event, so it must answer for that moment and not for
 * the last time the page was drawn. dispatch() and busy() may be called from anywhere, at any time.
 */
export function useTalk(facts: () => Facts, act: (action: Action, talk: Talk) => void) {
  const [talk, setTalk] = useState<Talk>(NO_TALK)
  const now = useRef(talk) // where it stands at this moment, which the page may not have drawn yet
  const latest = useRef({ facts, act })
  latest.current = { facts, act }

  const dispatch = useCallback((event: TalkEvent) => {
    const next = decide(now.current, latest.current.facts(), event)
    // Settled before anything is carried out: an action may itself report something at once.
    now.current = next.talk
    setTalk(next.talk)
    for (const action of next.actions) latest.current.act(action, next.talk)
  }, [])
  /** Voice has something going on, so End and Esc are its to handle. */
  const busy = useCallback(() => voiceBusy(now.current, latest.current.facts()), [])

  return { talk, dispatch, busy }
}
