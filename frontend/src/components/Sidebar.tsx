import type { Connection } from '../hooks/useAgent'
import { ago, duration } from '../lib/format'
import type { DoneEvent, Health, ServerStatus, SessionSummary } from '../lib/types'

type Props = {
  sessions: SessionSummary[]
  activeId: string | null
  busy: boolean
  health: Health | null
  healthError: string | null
  connection: Connection
  lastDone: DoneEvent | null
  onNew: () => void
  onOpen: (id: string) => void
}

export function Sidebar({ sessions, activeId, busy, health, healthError, connection, lastDone, onNew, onOpen }: Props) {
  return (
    <aside className="pane hidden md:flex w-64 shrink-0 flex-col rounded-2xl min-h-0">
      <div className="px-4 pt-5 pb-4 flex items-center gap-3">
        <Logo />
        <div>
          <div className="font-hud text-sm tracking-[.2em] glow">AXIOM</div>
          <div className="hud-label mt-0.5">local agent · v0.2</div>
        </div>
      </div>

      <div className="px-3">
        <button
          onClick={onNew}
          disabled={busy}
          className="w-full rounded-xl border border-edge py-2 px-3 text-sm hover:bg-glass-hi transition-colors flex items-center justify-between disabled:opacity-40"
        >
          <span>New session</span>
          <span className="font-mono text-[11px] text-dim">+</span>
        </button>
      </div>

      <nav className="mt-5 px-3 flex-1 min-h-0 overflow-y-auto">
        <div className="hud-label px-2 mb-2">sessions</div>
        {sessions.length === 0 && <p className="px-2 text-[13px] text-dim">No saved sessions yet.</p>}
        {sessions.map((s) => {
          const active = s.id === activeId
          return (
            <button
              key={s.id}
              onClick={() => onOpen(s.id)}
              disabled={busy}
              className={`w-full text-left flex items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors disabled:cursor-not-allowed ${
                active ? 'bg-glass-hi ring-glow' : 'text-dim hover:text-fg hover:bg-glass-hi'
              }`}
            >
              {active && <span className="w-1 h-4 rounded bg-ion shrink-0" />}
              <span className="truncate flex-1">{s.title}</span>
              <span className="font-mono text-[10.5px] text-dim shrink-0">{ago(s.updated)}</span>
            </button>
          )
        })}
      </nav>

      <div className="m-3 rounded-xl border border-edge p-3 well">
        <div className="hud-label mb-3">model array</div>
        <ul className="space-y-2.5 text-[13px]">
          <ServerRow name="Qwen4 35B-A3B" port=":8000" s={health?.servers.qwen} />
          <ServerRow name="Ideogram 4.6" port=":8001" s={health?.servers.image} />
          <ServerRow name="Transcribe 2" port=":8002" s={health?.servers.voice} />
        </ul>
        {healthError && <p className="mt-3 text-[11px] text-bad font-mono">backend unreachable</p>}

        <div className="grid grid-cols-2 gap-2 mt-4">
          <Stat label="link" value={connection === 'open' ? 'live' : connection} tone={connection === 'open' ? 'ion' : 'warn'} />
          <Stat label="last turn" value={lastDone ? duration(lastDone.ms) : '—'} />
          <Stat label="tokens" value={lastDone ? String(lastDone.tokens) : '—'} />
          <Stat label="tool rounds" value={lastDone ? String(lastDone.steps) : '—'} />
        </div>
      </div>
    </aside>
  )
}

function ServerRow({ name, port, s }: { name: string; port: string; s?: ServerStatus }) {
  const color = !s ? 'text-dim' : s.up ? (s.detail === 'busy' ? 'text-warn' : 'text-ok') : 'text-bad'
  const title = s ? `${s.up ? 'up' : 'down'} · ${s.detail}${s.ms != null ? ` · ${s.ms}ms` : ''}` : 'checking…'
  return (
    <li className="flex items-center gap-2" title={title}>
      <span className={`w-1.5 h-1.5 rounded-full bg-current dot-glow ${color} ${s?.detail === 'busy' ? 'blink' : ''}`} />
      <span className="flex-1 truncate">{name}</span>
      <span className="font-mono text-[11px] text-dim">{port}</span>
    </li>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'ion' | 'warn' }) {
  const color = tone === 'ion' ? 'text-ion glow' : tone === 'warn' ? 'text-warn' : 'text-fg'
  return (
    <div className="rounded-lg border border-edge p-2 min-w-0">
      <div className="hud-label truncate">{label}</div>
      <div className={`font-mono text-[15px] tabular-nums truncate ${color}`}>{value}</div>
    </div>
  )
}

export function Logo() {
  return (
    <div
      className="w-9 h-9 rounded-xl grid place-items-center ring-glow shrink-0"
      style={{ background: 'linear-gradient(135deg, rgba(98,230,255,.25), rgba(98,230,255,.04))' }}
    >
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="var(--ion)" strokeWidth="1.6" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.5 2.5M16.5 16.5 19 19M5 19l2.5-2.5M16.5 7.5 19 5" />
      </svg>
    </div>
  )
}
