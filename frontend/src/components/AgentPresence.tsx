import type { Presence } from '../lib/core/presence'
import { VoiceOrb } from './VoiceOrb'

type Props = {
  presence: Presence
  showCore: boolean // the core is docked here, rather than centre screen or in the running turn
}

/**
 * Axiom's status in the conversation header (the wording comes from lib/core/presence).
 * This is the one place the status is announced to screen readers, wherever the core is.
 * While the core is elsewhere the same words are on screen beside it, so here they are
 * hidden from sight only.
 */
export function AgentPresence({ presence, showCore }: Props) {
  const { phase, label, detail } = presence
  return <div className={`agent-presence presence-${phase}${showCore ? '' : ' is-away'}`} aria-label="Axiom status" title={showCore ? `${label} — ${detail}` : undefined}>
    {showCore && <VoiceOrb phase={phase} />}
    <div className="presence-copy" role="status" aria-live="polite">
      <div className="presence-label"><span className="status-dot" />{label}</div>
      <p>{detail}</p>
    </div>
  </div>
}
