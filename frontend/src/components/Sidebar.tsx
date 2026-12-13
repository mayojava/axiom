import { useEffect, useRef } from 'react'
import { ago } from '../lib/format'
import type { SessionSummary } from '../lib/types'
import { Icon } from './Icon'

type Props = { sessions: SessionSummary[]; activeId: string | null; busy: boolean; open: boolean; error: string | null; onToggle: () => void; onClose: () => void; onFiles: () => void; onSystem: () => void; onNew: () => void; onOpen: (id: string) => void }

export function Sidebar({ sessions, activeId, busy, open, error, onToggle, onClose, onFiles, onSystem, onNew, onOpen }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal(); if (!open && dialog.current?.open) dialog.current.close() }, [open])
  return <>
    <nav className="navigation-rail pane" aria-label="Main navigation">
      <button className="rail-action selected" onClick={onToggle} aria-expanded={open} aria-controls="session-drawer">
        <Icon name="chat" />
        <span>Chats</span>
      </button>
      <button className="rail-action" onClick={onFiles}>
        <Icon name="folder" />
        <span>Files</span>
      </button>
      <div className="rail-divider" />
      <button className="rail-action" onClick={onNew} disabled={busy} aria-label="New chat">
        <Icon name="plus" />
        <span>New</span>
      </button>
      <button className="rail-action rail-system" onClick={onSystem}><Icon name="cpu" /><span>System</span></button>
    </nav>
    <dialog ref={dialog} id="session-drawer" className="session-drawer" aria-labelledby="sessions-title" onCancel={onClose} onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose() } }}>
      <header className="drawer-heading">
        <h2 id="sessions-title">Chats</h2>
        <button className="icon-button" onClick={onClose} aria-label="Close chats">
          <Icon name="close" />
        </button>
      </header>
      <button className="secondary-button new-session" onClick={onNew} disabled={busy}>
        <span>New chat</span>
        <Icon name="plus" />
      </button>{error && <p className="inline-error" role="alert">{error}</p>}<div className="session-list">{sessions.length === 0 && <p className="empty-note">Your saved conversations will appear here.</p>}{sessions.map((session) => <button key={session.id} className={`session-row ${session.id === activeId ? 'active' : ''}`} onClick={() => onOpen(session.id)} disabled={busy} aria-current={session.id === activeId ? 'page' : undefined} title={session.title}>
        <span>{session.title}</span>
        <time>{ago(session.updated)}</time>
        <Icon name="chevron" />
      </button>)}</div>
    </dialog>
  </>
}
