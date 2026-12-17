import type { Presence } from '../lib/core/presence'
import { Icon, type IconName } from './Icon'
import { VoiceOrb } from './VoiceOrb'

export type Suggestion = { title: string; prompt: string; icon: IconName }

type Props = {
  presence: Presence
  suggestions: Suggestion[]
  onPick: (prompt: string) => void
  disabled: boolean
}

/**
 * An empty conversation: the core at the centre, the suggestions around it.
 * This is the only screen where the core is large. The order here is the reading order
 * (heading, suggestions); CSS puts the core first for the eye. The core and its status chip
 * are hidden from screen readers because the status is announced from the header.
 */
export function EmptyState({ presence, suggestions, onPick, disabled }: Props) {
  const idle = presence.phase === 'idle'
  return <div className={`empty-state presence-${presence.phase}`}>
    <h2>Start with an idea.</h2>
    <p className="empty-lede">{idle ? 'Research, create, check scores, or work with your files.' : presence.detail}</p>
    <div className="suggestion-grid">{suggestions.map((item) => <button key={item.title} disabled={disabled} onClick={() => onPick(item.prompt)} title={item.prompt}>
      <Icon name={item.icon} />
      <span>{item.title}</span>
      <Icon name="chevron" />
    </button>)}</div>
    <div className="empty-core" aria-hidden="true">
      <VoiceOrb phase={presence.phase} />
    </div>
    <div className="empty-status" aria-hidden="true"><span className="status-dot" />{presence.label}</div>
  </div>
}
