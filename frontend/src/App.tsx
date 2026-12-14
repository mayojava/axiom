import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Logo } from './components/Brand'
import { AgentPresence, hasPendingApproval } from './components/AgentPresence'
import { Composer } from './components/Composer'
import { Icon, type IconName } from './components/Icon'
import { RightPanel, type PanelTab } from './components/RightPanel'
import { Sidebar } from './components/Sidebar'
import { TurnView } from './components/TurnView'
import { useAgent } from './hooks/useAgent'
import { usePoll } from './hooks/usePoll'
import { useRecorder } from './hooks/useRecorder'
import { api } from './lib/api'
import type { DoneEvent } from './lib/types'

const SUGGESTIONS: { title: string; prompt: string; icon: IconName }[] = [
  { title: 'Check today’s football scores', prompt: 'What are today’s Champions League scores?', icon: 'scores' },
  { title: 'Create a podcast banner', prompt: 'Make a 1500×500 banner for a football podcast called Football Signal HQ', icon: 'image' },
  { title: 'Research an idea', prompt: 'Search for the latest MLX release and save a summary to mlx.md', icon: 'search' },
  { title: 'Explore workspace files', prompt: 'List the files in the workspace', icon: 'folder' },
]

export default function App() {
  const health = usePoll(api.health, 5000)
  const sessions = usePoll(api.sessions)
  const files = usePoll(api.files)
  const memory = usePoll(api.memory)
  const refreshAfterTurn = useCallback(() => {
    sessions.refresh()
    files.refresh()
    health.refresh()
    memory.refresh() // the agent may have remembered something this turn
  }, [sessions.refresh, files.refresh, health.refresh, memory.refresh])
  const forget = useCallback(async (id: string) => {
    await api.forget(id)
    await memory.refresh()
  }, [memory.refresh])
  const agent = useAgent(refreshAfterTurn)
  const [draft, setDraft] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [panelTab, setPanelTab] = useState<PanelTab>('system')
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const send = (text = draft) => {
    if (agent.send(text)) setDraft('')
  }

  // ---------- voice: record → backend /transcribe → voice server (other laptop) → send ----------
  const [transcribing, setTranscribing] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const sendRef = useRef(agent.send)
  sendRef.current = agent.send
  const recorder = useRecorder({
    onError: setVoiceError,
    onRecorded: async (wav) => {
      setTranscribing(true)
      try {
        const text = (await api.transcribe(wav)).trim()
        if (!text) setVoiceError('Didn’t catch any speech. Try again a little closer to the mic.')
        // If the agent can't take it right now, keep the words in the box rather than losing them.
        else if (!sendRef.current(text)) setDraft((current) => (current ? `${current} ${text}` : text))
      } catch (error) {
        setVoiceError(error instanceof Error ? error.message : 'Transcription failed.')
      } finally {
        setTranscribing(false)
      }
    },
  })
  const toggleVoice = () => {
    setVoiceError(null)
    if (recorder.state === 'recording') recorder.stop()
    else if (recorder.state === 'idle' && !transcribing) void recorder.start()
  }
  const openPanel = (tab: PanelTab) => {
    setPanelTab(tab)
    setPanelOpen(true)
  }
  const preview = (file: string) => {
    setSelectedFile(file)
    openPanel('preview')
  }
  const edit = (file: string) => {
    setDraft(`Edit ${file}: `)
    if (window.matchMedia('(max-width: 900px)').matches) setPanelOpen(false)
  }
  const newSession = () => {
    if (agent.busy) return
    agent.newSession()
    setDraft('')
    setSessionError(null)
    setHistoryOpen(false)
  }
  const openSession = async (id: string) => {
    if (agent.busy) return
    setSessionError(null)
    try {
      await agent.openSession(id)
      setHistoryOpen(false)
    } catch {
      setSessionError('Couldn’t open this conversation. Please try again.')
    }
  }
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scrollRef.current?.scrollTo({
      top: agent.turns.length ? scrollRef.current.scrollHeight : 0,
      behavior: reduced ? 'instant' : 'smooth',
    })
  }, [agent.turns])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !historyOpen) setPanelOpen(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [historyOpen])
  const lastDone = useMemo(() => {
    for (let i = agent.turns.length - 1; i >= 0; i--) {
      const done = agent.turns[i].events.find((event): event is DoneEvent => event.type === 'done')
      if (done) return done
    }
    return null
  }, [agent.turns])
  const qwen = health.data?.servers.qwen
  const currentTurn = agent.turns.at(-1)
  const thinking = agent.busy && !hasPendingApproval(currentTurn)
  const offline = agent.connection !== 'open'
  const modelStatus = offline ? 'Agent offline' : health.error ? 'Model status unavailable' : qwen?.up ? `${qwen.detail} · on-device` : 'Model not loaded'

  return <div className="app-shell field">
    <header className="app-topbar">
      <div className="app-brand">
        <Logo spinning={thinking} />
        <span>AXIOM</span>
      </div>
      <span className="app-tagline">Personal intelligence</span>
      <span className={`topbar-connection ${offline ? 'neutral' : 'positive'}`}><span className="status-dot" />{offline ? 'Connecting' : 'Agent connected'}</span>
      <button className={`system-trigger secondary-button ${panelOpen && panelTab === 'system' ? 'is-active' : ''}`} onClick={() => panelOpen && panelTab === 'system' ? setPanelOpen(false) : openPanel('system')} aria-controls="right-panel" aria-expanded={panelOpen && panelTab === 'system'}>
        <Icon name="activity" />
        <span>System status</span>
      </button>
    </header>
    <div className={`app-body ${panelOpen ? 'with-panel' : ''}`}>
      <Sidebar sessions={sessions.data ?? []} activeId={agent.sessionId} busy={agent.busy} open={historyOpen} error={sessionError ?? (sessions.error ? 'Couldn’t load your saved conversations. Please try again.' : null)} onToggle={() => setHistoryOpen((open) => !open)} onClose={() => setHistoryOpen(false)} onFiles={() => openPanel('workspace')} onSystem={() => openPanel('system')} onNew={newSession} onOpen={openSession} />
      <main className="conversation pane" aria-label="Conversation">
        <header className="conversation-header">
          <div className="conversation-heading">
            <h1>{agent.title}</h1>
            <p>
              <span className={`status-dot ${!health.error && qwen?.up ? 'positive' : 'neutral'}`} />{modelStatus}</p>
          </div>
          <AgentPresence connection={agent.connection} busy={agent.busy} modelReady={Boolean(qwen?.up) && !health.error} checking={!health.data && !health.error} turn={currentTurn} />
          <button aria-label={panelOpen ? 'Hide right panel' : 'Open details panel'} className={`preview-trigger secondary-button ${panelOpen ? 'is-active' : ''}`} onClick={() => panelOpen ? setPanelOpen(false) : setPanelOpen(true)} aria-controls="right-panel" aria-expanded={panelOpen}>
            <Icon name="panel" />
            <span>{panelOpen ? 'Hide details' : 'Details'}</span>
          </button>
        </header>
        <section ref={scrollRef} className="conversation-scroll" aria-label="Messages">
          <div className="message-column">{agent.turns.length === 0 ? <EmptyState onPick={(text) => send(text)} disabled={offline || agent.busy} /> : agent.turns.map((turn, index) => <TurnView key={`${agent.sessionId ?? 'new'}-${index}`} turn={turn} running={agent.busy && index === agent.turns.length - 1} onEdit={edit} onPreview={preview} onRespond={agent.respond} />)}</div>
        </section>
        <div className="composer-area"><Composer value={draft} onChange={setDraft} onSend={() => send()} disabled={offline} busy={agent.busy} voice={{
          state: transcribing ? 'transcribing' : recorder.state,
          seconds: recorder.seconds,
          available: Boolean(health.data?.servers.voice.up) && !health.error,
          error: voiceError,
          onToggle: toggleVoice,
        }} />
        </div>
      </main>
      <RightPanel open={panelOpen} tab={panelTab} onTab={setPanelTab} onClose={() => setPanelOpen(false)} files={files.data ?? []} filesError={files.error} onRefresh={files.refresh} selectedFile={selectedFile} onPreview={preview} onEdit={edit} health={health.data} healthError={health.error} connection={agent.connection} lastDone={lastDone} memories={memory.data ?? []} memoryError={memory.error} onForget={forget} />
    </div>
  </div>
}

function EmptyState({ onPick, disabled }: { onPick: (text: string) => void; disabled: boolean }) {
  return <div className="empty-state">
    <h2>Start with an idea.</h2>
    <p>Research, create, check scores, or work with your files.</p>
    <div className="suggestion-grid">{SUGGESTIONS.map((item) => <button key={item.title} disabled={disabled} onClick={() => onPick(item.prompt)} title={item.prompt}>
      <Icon name={item.icon} />
      <span>{item.title}</span>
      <Icon name="chevron" />
    </button>)}</div>
  </div>
}
