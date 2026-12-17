import { useEffect, useRef, useState } from 'react'
import type { Presence } from '../lib/core/presence'
import { clock } from '../lib/format'
import { VoiceOrb } from './VoiceOrb'

type Props = {
  presence: Presence
  started?: number // when the turn began, in Unix seconds
  showCore: boolean // false once this line has scrolled out of view: the core is in the header then
  onSeen: (inView: boolean) => void // told whenever this line comes into view or leaves it
}

/**
 * What Axiom is doing right now, as one compact line inside the running turn: the core, the
 * activity, what it is acting on, and for how long. It leaves when the answer lands.
 * Hidden from screen readers, because the same status is announced once, from the header.
 */
export function WorkingLine({ presence, started, showCore, onSeen }: Props) {
  const line = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(timer)
  }, [])

  // A long turn scrolls this line away. The app is told, so that the core can dock in the header
  // for as long as the line is out of sight. In view means at least half of it is showing.
  const seen = useRef(onSeen)
  seen.current = onSeen
  useEffect(() => {
    const element = line.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const watcher = new IntersectionObserver((entries) => seen.current((entries.at(-1)?.intersectionRatio ?? 1) >= 0.5), { threshold: 0.5 })
    watcher.observe(element)
    return () => {
      watcher.disconnect()
      seen.current(true) // the next turn's line starts in view
    }
  }, [])

  return <div ref={line} className={`working-line presence-${presence.phase}`} aria-hidden="true">
    {showCore ? <VoiceOrb phase={presence.phase} /> : <span className="working-core-slot" />}
    <div className="working-copy">
      <div className="working-head">
        <span className="working-headline">{presence.headline}</span>
        <span className="working-clock">{clock(started === undefined ? 0 : now - started)}</span>
      </div>
      <p className="working-subject">{presence.subject || presence.detail}</p>
    </div>
  </div>
}
