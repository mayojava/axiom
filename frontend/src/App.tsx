import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { Sidebar } from './components/Sidebar'
import { TurnView } from './components/TurnView'
import { Workspace } from './components/Workspace'
import { useAgent } from './hooks/useAgent'
import { usePoll } from './hooks/usePoll'
import { api } from './lib/api'
import type { DoneEvent } from './lib/types'

const SUGGESTIONS = [
  'What are today’s Champions League scores?',
  'Make a 1500×500 banner for a football podcast called Football Signal HQ',
  'Search for the latest MLX release and save a summary to mlx.md',
  'List the files in the workspace',
]

export default function App() {
  const health = usePoll(api.health, 5000)
  const sessions = usePoll(api.sessions)
  const files = usePoll(api.files)

  const refreshAfterTurn = useCallback(() => {
    sessions.refresh()
    files.refresh()
    health.refresh()
  }, [sessions.refresh, files.refresh, health.refresh])

  const agent = useAgent(refreshAfterTurn)
  const [draft, setDraft] = useState('')

  const send = (text = draft) => {
    if (agent.send(text)) setDraft('')
  }

  // Keep the newest message in view while events stream in.
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [agent.turns])

  const lastDone = useMemo(() => {
    for (let i = agent.turns.length - 1; i >= 0; i--) {
      const d = agent.turns[i].events.find((e): e is DoneEvent => e.type === 'done')
      if (d) return d
    }
    return null
  }, [agent.turns])

  const qwen = health.data?.servers.qwen
  const offline = agent.connection !== 'open'

  return (
    <div className="field h-full relative">
      <div
        className="relative z-10 h-full flex gap-3"
        style={{
          paddingTop: 'calc(.75rem + env(safe-area-inset-top, 0px))',
          paddingBottom: 'calc(.75rem + env(safe-area-inset-bottom, 0px))',
          paddingLeft: 'max(12px, env(safe-area-inset-left, 0px))',
          paddingRight: 'max(12px, env(safe-area-inset-right, 0px))',
        }}
      >
        <Sidebar
          sessions={sessions.data ?? []}
          activeId={agent.sessionId}
          busy={agent.busy}
          health={health.data}
          healthError={health.error}
          connection={agent.connection}
          lastDone={lastDone}
          onNew={agent.newSession}
          onOpen={agent.openSession}
        />

        <main className="pane flex-1 min-w-0 flex flex-col rounded-2xl overflow-hidden">
          <header className="gutter py-3 flex items-center gap-3 border-b border-edge">
            <div className="min-w-0 flex-1">
              <h1 className="font-hud text-[13px] tracking-[.18em] uppercase truncate">{agent.title}</h1>
              <div className="hud-label mt-1 flex items-center gap-2">
                <span className={`w-1.5 h-1.5 rounded-full bg-current dot-glow ${qwen?.up ? 'text-ok' : 'text-bad'}`} />
                {qwen?.up ? `${qwen.detail} · on-device` : offline ? 'agent offline' : 'model not loaded'}
              </div>
            </div>
            <button
              onClick={agent.newSession}
              disabled={agent.busy}
              className="md:hidden rounded-lg border border-edge px-2.5 py-1 text-xs disabled:opacity-40"
            >
              New
            </button>
          </header>

          <section ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
            <div className="gutter py-6 max-w-3xl mx-auto space-y-10">
              {agent.turns.length === 0 ? (
                <EmptyState onPick={(t) => send(t)} disabled={offline || agent.busy} />
              ) : (
                agent.turns.map((t, i) => (
                  <TurnView
                    key={i}
                    turn={t}
                    running={agent.busy && i === agent.turns.length - 1}
                    onEdit={(file) => setDraft(`Edit ${file}: `)}
                    onRespond={agent.respond}
                  />
                ))
              )}
            </div>
          </section>

          <div className="gutter pb-4 pt-2">
            {offline && (
              <p className="max-w-3xl mx-auto mb-2 font-mono text-[11px] text-warn">
                Can't reach the agent server. Is <code>uvicorn app.main:app --port 8080</code> running? Retrying…
              </p>
            )}
            <Composer value={draft} onChange={setDraft} onSend={() => send()} disabled={offline} busy={agent.busy} />
          </div>
        </main>

        <Workspace files={files.data ?? []} onRefresh={files.refresh} />
      </div>
    </div>
  )
}

function EmptyState({ onPick, disabled }: { onPick: (t: string) => void; disabled: boolean }) {
  return (
    <div className="pt-[12vh]">
      <div className="font-hud text-2xl tracking-[.3em] text-ion glow">AXIOM</div>
      <p className="mt-3 text-dim max-w-md">
        A local agent on this Mac. It can search the web, read pages, check live scores, work with files and make
        images.
      </p>
      <div className="mt-8 grid sm:grid-cols-2 gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            disabled={disabled}
            onClick={() => onPick(s)}
            className="text-left rounded-xl border border-edge px-4 py-3 text-sm well hover:bg-glass-hi hover:ring-glow transition disabled:opacity-40"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}
