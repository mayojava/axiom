import { useEffect, useRef } from 'react'
import { Icon, type IconName } from './Icon'

type Props = { value: string; onChange: (value: string) => void; onSend: () => void; disabled: boolean; busy: boolean }
const TOOLS: { name: string; icon: IconName }[] = [{ name: 'Web', icon: 'globe' }, { name: 'Files', icon: 'folder' }, { name: 'Scores', icon: 'scores' }, { name: 'Images', icon: 'image' }]

export function Composer({ value, onChange, onSend, disabled, busy }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 200)}px` } }, [value])
  useEffect(() => { if (value.endsWith(': ')) ref.current?.focus() }, [value])
  return <div className="composer-wrap">
    <form onSubmit={(event) => { event.preventDefault(); onSend() }} className="composer">
      <label htmlFor="prompt" className="sr-only">Message Axiom</label>
      <textarea id="prompt" ref={ref} rows={1} value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); onSend() } }} placeholder={disabled ? 'Connecting to the agent…' : 'Your next move starts here.'} />
      <div className="composer-controls">
        <div className="capability-list" aria-label="Available capabilities">{TOOLS.map((tool) => <span key={tool.name}>
          <Icon name={tool.icon} />{tool.name}</span>)}</div>
        <div className="composer-actions">
          <button type="button" className="voice-control" disabled aria-label="Voice input (coming soon)" title="Voice input is coming in a later step">
            <span className="orb" aria-hidden="true" />
            <span>Voice <span className="voice-soon">· soon</span>
            </span>
          </button>
          <button type="submit" disabled={disabled || busy || !value.trim()} className="send-button">
            <Icon name="arrow" />
            <span>{busy ? 'Working…' : 'Send'}</span>
          </button>
        </div>
      </div>
    </form>
    <p className="composer-hint">Enter to send <span>·</span> Shift+Enter for a new line</p>
  </div>
}
