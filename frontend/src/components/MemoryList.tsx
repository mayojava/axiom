import { useState } from 'react'
import { ago } from '../lib/format'
import type { Memory } from '../lib/types'
import { Icon } from './Icon'

type Props = { memories: Memory[]; error: string | null; onForget: (id: string) => Promise<void> }

/** What Axiom remembers about you across sessions. Each fact can be removed. */
export function MemoryList({ memories, error, onForget }: Props) {
  const [removing, setRemoving] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const forget = async (id: string) => {
    setRemoving(id)
    setFailed(null)
    try {
      await onForget(id)
    } catch {
      setFailed(id)
    } finally {
      setRemoving(null)
    }
  }

  return (
    <div className="workspace-content">
      <p className="workspace-path">
        {memories.length} {memories.length === 1 ? 'fact' : 'facts'} · used in every new conversation
      </p>
      {error && <p className="inline-error" role="status">Couldn’t refresh memory. Showing the last list.</p>}
      {memories.length === 0 ? (
        <div className="workspace-empty">
          <Icon name="user" />
          <p>When you tell Axiom about yourself, like what you’ve learned or what you’re building, it saves the lasting facts here.</p>
        </div>
      ) : (
        <section className="workspace-files" style={{ borderTop: 0, marginTop: 0, paddingTop: 0 }}>
          <ul>
            {memories.map((m) => (
              <li key={m.id} style={{ alignItems: 'flex-start' }}>
                <Icon name="user" />
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.5 }}>
                  {m.fact}
                  <time style={{ display: 'block', marginTop: 2 }}>{ago(m.created)}</time>
                  {failed === m.id && <span className="inline-error" style={{ display: 'block' }}>Couldn’t forget this. Try again.</span>}
                </span>
                <button
                  className="icon-button"
                  onClick={() => forget(m.id)}
                  disabled={removing === m.id}
                  aria-label={`Forget: ${m.fact}`}
                  title="Forget this"
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="sandbox-note">
        <Icon name="shield" />Stored on this Mac in data/memory.json
      </p>
    </div>
  )
}
