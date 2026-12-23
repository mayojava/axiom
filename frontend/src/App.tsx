import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Logo } from './components/Brand'
import { AgentPresence } from './components/AgentPresence'
import { Composer } from './components/Composer'
import { EmptyState, type Suggestion } from './components/EmptyState'
import { Icon } from './components/Icon'
import { RightPanel, type PanelTab } from './components/RightPanel'
import { Sidebar } from './components/Sidebar'
import { TurnView } from './components/TurnView'
import { useAgent } from './hooks/useAgent'
import { usePictures } from './hooks/usePictures'
import { usePoll } from './hooks/usePoll'
import { useRecorder } from './hooks/useRecorder'
import { useSpeaker } from './hooks/useSpeaker'
import { useTalk } from './hooks/useTalk'
import { api } from './lib/api'
import { corePlace, describePresence, hasPendingApproval, impulseOf, newsSince, NOTHING_SEEN } from './lib/core/presence'
import { coreSignal, kick, strike } from './lib/core/signal'
import { moveWith } from './lib/core/transition'
import { oneAtATime, picturesAllowed, savePictures } from './lib/pictures'
import { createLines, lineNews } from './lib/voice/lines'
import { replyAloud } from './lib/voice/say'
import { connectionEvent, TALK, type Action, type Facts, type Talk } from './lib/voice/talk'
import type { DoneEvent } from './lib/types'

/** A recording on its way to becoming words. `keep`: the words go into the message box, not to Axiom. */
type Job = { keep: boolean }

const SUGGESTIONS: Suggestion[] = [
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
  const [transcribing, setTranscribing] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [lineInView, setLineInView] = useState(true) // the running turn's working line is on screen
  const scrollRef = useRef<HTMLDivElement>(null)

  // ---------- Axiom's voice: the answer to a spoken message is said aloud ----------
  const speaker = useSpeaker({
    voice: health.error ? undefined : health.data?.servers.voice,
    onLevel: (level) => {
      coreSignal.level = level // the core moves with Axiom's voice, as it does with yours
    },
    onError: setVoiceError,
  })

  // ---------- pictures: attached in the message box, saved in the workspace when the message goes ----------
  const attached = usePictures()
  const [sending, setSending] = useState(false) // a message's pictures are on their way to the workspace
  const uploads = useRef(oneAtATime())
  // Off only when the model server says the model is text only (lib/pictures.ts).
  const seeing = picturesAllowed(health.error ? undefined : health.data?.servers.qwen)
  const { current: waitingPictures, saved: pictureSaved, remove: takeOut, setProblem: setPictureProblem } = attached
  const addPictures = (files: File[]) => {
    if (seeing.allowed) attached.add(files)
    else setPictureProblem(seeing.reason)
  }

  // ---------- sending ----------
  // A message goes a moment after it is asked for: the browser runs a view transition's update a
  // frame later, a transcription takes seconds, and pictures are uploaded first. So the code that
  // sends reads the latest state from here, not the state it was created with, or two quick
  // presses of Enter would send twice.
  const latest = useRef({ draft, send: agent.send, canSend: false, answersAloud: false, connected: false, speaking: false, noPictures: seeing.reason })
  latest.current = {
    draft,
    send: agent.send,
    canSend: !agent.busy && agent.connection === 'open',
    // A spoken message is answered aloud while voice replies are on and there is a voice to answer with.
    answersAloud: speaker.replies && speaker.choice.kind !== 'none',
    connected: agent.connection === 'open',
    speaking: speaker.speaking,
    noPictures: seeing.reason, // why the model can't take pictures; null while it can
  }
  const spokenTurn = useRef(false) // the turn on screen was sent as a spoken message, to be answered aloud
  const jobs = useRef(new Set<Job>()) // the recordings that are being made into words

  // ---------- the voice conversation ----------
  // After a spoken message is answered aloud, the microphone opens again by itself, until the
  // conversation ends. What happens next is decided by the rules in lib/voice/talk.ts; here each
  // decision is carried out. Both functions are called only when something happens, never while
  // the page is being drawn, so they can name the recorder, which is set up further down.
  const facts = (): Facts => ({
    recording: recorder.live(),
    transcribing: recorder.pending() || jobs.current.size > 0,
    speaking: latest.current.speaking,
    visible: document.visibilityState === 'visible',
    connected: latest.current.connected,
  })
  const act = (action: Action, now: Talk) => {
    // What stops Axiom's voice, keeps your words back or ends the conversation also ends the
    // lines it says while it works. Only a spoken message going on its way leaves them be.
    if (action === 'stop-speech' || action === 'hold-words' || action === 'silence-answer' || action === 'falling-tone') lines.tell({ type: 'over' })
    switch (action) {
      case 'stop-speech': return speaker.stop() // Axiom never talks over the microphone
      case 'stop-answer': return speaker.stopAnswer()
      case 'open-mic': return void recorder.start(now.mic === 'reopened' ? { silenceMs: TALK.silenceMs } : undefined)
      case 'send-recording': return recorder.stop()
      case 'close-mic': return recorder.end()
      case 'hold-words':
        recorder.hold()
        for (const job of jobs.current) job.keep = true
        return
      case 'silence-answer':
        spokenTurn.current = false
        return
      case 'rising-tone': return void speaker.tone('rising').then(() => dispatch({ type: 'toned' }))
      case 'falling-tone': return void speaker.tone('falling')
    }
  }
  const { talk, dispatch, busy: voiceBusy } = useTalk(facts, act)

  // ---------- what Axiom says while it works ----------
  // After a message you spoke, Axiom is not silent until its answer: a soft note says it heard
  // you, then short lines say that it is working, and on what. The rules are in
  // lib/voice/lines.ts; here they are told what happens. The speaker skips a line it cannot say.
  const voice = useRef({ line: speaker.line, tone: speaker.tone })
  voice.current = { line: speaker.line, tone: speaker.tone }
  const [lines] = useState(() => createLines({
    say: (line) => voice.current.line(line),
    tone: () => void voice.current.tone('heard'),
    now: () => performance.now(),
    later: (run, ms) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
  }))
  useEffect(() => () => lines.tell({ type: 'over' }), [lines]) // no line after the page is gone
  const keepWords = (text: string) => setDraft((current) => (current ? `${current} ${text}` : text))

  /**
   * Sends the message box, or `words` when given, and moves the core to the new turn as it appears.
   * Pictures waiting in the box go with it: they are saved in the workspace first, and stay in
   * the box until the message has gone.
   * Words that were spoken come with their `job`. They go into the box instead of being lost
   * when they can't be sent right now, and when voice was ended while they were on their way.
   */
  const send = useCallback((words?: string, job?: Job) => {
    const spoken = job !== undefined
    /** Hands the message to the agent. `names` are its pictures in the workspace, `ids` the same pictures in the box. */
    const deliver = (names: string[], ids: number[]) => {
      const text = words ?? latest.current.draft
      if (job) jobs.current.delete(job) // from here the words are sent or in the box, no longer on their way
      try {
        if (job?.keep) return keepWords(text)
        const aloud = spoken && latest.current.answersAloud
        // Nothing takes pictures out of the box while they are uploaded (the ✕ and New chat are
        // held until it ends). Were one gone all the same, the message would not go without it.
        const box = waitingPictures()
        const sent = ids.every((id) => box.some((picture) => picture.id === id)) && latest.current.send(text, aloud, names)
        if (sent) {
          spokenTurn.current = aloud
          takeOut(...ids) // they are in the message now; and what was said about a picture is over
        }
        if (sent && !spoken) setDraft('')
        else if (!sent && spoken) keepWords(text)
        if (sent) dispatch({ type: 'sent', spoken, aloud })
        else if (spoken) dispatch({ type: 'unsent' })
      } finally {
        // In the same update as the send, so the status goes straight from Transcribing to Thinking,
        // and the Send button from Uploading to Working.
        if (spoken) setTranscribing(jobs.current.size > 0)
        if (ids.length > 0) uploaded()
      }
    }
    /** The pictures' upload is over, whether or not the message went: the next one may start. */
    const uploaded = () => {
      uploads.current.end()
      setSending(false)
    }
    /** The same, with the core moving to the new turn. */
    const go = (names: string[] = [], ids: number[] = []) => {
      // A message that can't go changes nothing on screen, so there is nothing to move.
      if (!latest.current.canSend || job?.keep || !((words ?? latest.current.draft).trim() || names.length > 0)) return deliver(names, ids)
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      moveWith(document, still, () => {
        flushSync(() => deliver(names, ids))
        // Bring the new turn into view before the browser looks for where the core lands, so that
        // it lands in the message area and never over the composer.
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'instant' })
      })
    }
    /** A message that can't start: spoken words are kept in the box, and typed ones are there already. */
    const hold = () => {
      if (!job) return
      jobs.current.delete(job)
      keepWords(words ?? '')
      setTranscribing(jobs.current.size > 0)
      if (!job.keep) dispatch({ type: 'unsent' })
    }

    const waiting = waitingPictures()
    // Words that are only being kept go into the box beside the pictures; nothing is uploaded for them.
    if (waiting.length === 0 || job?.keep) return go()
    if (latest.current.noPictures) {
      // The model stopped taking pictures after these were attached.
      setPictureProblem(`${latest.current.noPictures} Remove the pictures to send this message.`)
      return hold()
    }
    // One upload at a time: a second Enter while the pictures are on their way starts nothing.
    if (!latest.current.canSend || !uploads.current.begin()) return hold()
    setSending(true)
    void savePictures(waiting, api.upload, pictureSaved).then(
      (names) => go(names, waiting.map((picture) => picture.id)), // which ends the upload as the message goes
      (error) => {
        setPictureProblem(error instanceof Error ? error.message : 'The pictures couldn’t be uploaded.')
        hold()
        uploaded()
      },
    )
  }, [waitingPictures, pictureSaved, takeOut, setPictureProblem, dispatch])
  const typeDraft = useCallback((value: string) => {
    setDraft(value)
    kick(coreSignal, 0.1) // the core stirs as you type
  }, [])

  // ---------- voice: record → backend /transcribe → voice server (other laptop) → send ----------
  const recorder = useRecorder({
    onError: (message) => {
      setVoiceError(message)
      dispatch({ type: 'unheard' })
    },
    onLevel: (level) => {
      coreSignal.level = level // the core moves with your voice
    },
    // A recording arrives to be sent, or to be kept: voice was ended before it was sent.
    onRecorded: async (wav, fate) => {
      const job: Job = { keep: fate === 'keep' }
      jobs.current.add(job)
      setTranscribing(true)
      // From here until the answer there would be silence: Axiom says it heard you, then that it is working.
      if (!job.keep && latest.current.answersAloud) lines.tell({ type: 'heard' })
      let problem: string | null = null
      try {
        const text = (await api.transcribe(wav)).trim()
        if (text) return send(text, job) // which also ends "transcribing"
        // Kept words that turn out to be no words at all are nothing to report.
        if (!job.keep) problem = 'Didn’t catch any speech. Try again a little closer to the mic.'
      } catch (error) {
        problem = error instanceof Error ? error.message : 'Transcription failed.'
      }
      jobs.current.delete(job)
      setTranscribing(jobs.current.size > 0)
      if (problem) setVoiceError(problem)
      if (!job.keep) dispatch({ type: 'unheard' })
    },
    onSilence: () => dispatch({ type: 'silence' }),
  })
  const toggleVoice = () => {
    setVoiceError(null)
    setPictureProblem(null) // one sentence shows under the box: an old one must not hide what comes next
    speaker.prime() // inside the click: a browser lets sound start only from one
    dispatch({ type: 'voice' })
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
  // While a message's pictures are on their way, the conversation is held as it is while a turn
  // runs: the message goes to whichever conversation is open when the upload ends, and that must
  // be the one it was written in.
  const cannotLeave = agent.busy || sending
  const newSession = () => {
    if (cannotLeave) return
    dispatch({ type: 'left' })
    agent.newSession()
    setDraft('')
    attached.clear()
    setSessionError(null)
    setHistoryOpen(false)
  }
  const openSession = async (id: string) => {
    if (cannotLeave) return
    dispatch({ type: 'left' })
    setSessionError(null)
    try {
      await agent.openSession(id)
      setHistoryOpen(false)
    } catch {
      setSessionError('Couldn’t open this conversation. Please try again.')
    }
  }
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scrollRef.current?.scrollTo({
      top: agent.turns.length ? scrollRef.current.scrollHeight : 0,
      behavior: reduced ? 'instant' : 'smooth',
    })
  }, [agent.turns])
  // The core answers what happens in the running turn: a ring goes out for each tool step, a
  // larger one for the answer. A conversation that is reopened is history, and rings nothing.
  // In a turn that was sent as a spoken message, Axiom also says the opening of its answer, and
  // says so each time a tool needs your approval. The conversation hears how the turn went:
  // that it failed, or what became of saying its answer.
  const seen = useRef(NOTHING_SEEN)
  const say = speaker.say
  const { live: micLive, pending: micPending } = recorder
  useEffect(() => {
    const { news, seen: now } = newsSince(seen.current, agent.turns, agent.busy)
    seen.current = now
    for (const event of news) strike(coreSignal, impulseOf(event), performance.now() / 1000)
    // The lines hear what Axiom is doing, and end with the answer: it waits for a line in the
    // air to finish, and no line starts after it.
    // Only a turn you spoke has lines: a typed one that is still running while you dictate says nothing.
    for (const event of spokenTurn.current ? news : []) {
      const told = lineNews(event)
      if (told) lines.tell(told)
    }
    if (news.some((event) => event.type === 'error')) dispatch({ type: 'failed' })
    const answered = news.some((event) => event.type === 'answer')
    const words = replyAloud(news, spokenTurn.current, micLive() || micPending())
    // Only the end of the answer opens the microphone again: the line about an approval is said
    // while the turn still waits. Speech that fails ends a conversation whichever it was.
    if (words) void say(words).then((outcome) => (answered || outcome === 'failed') && dispatch({ type: 'said', outcome }))
    else if (answered) dispatch({ type: 'said', outcome: 'failed' }) // in a conversation, an answer that is not said ends it
  }, [agent.turns, agent.busy, say, dispatch, micLive, micPending, lines])
  // The lines belong to a spoken message on its way to a spoken answer. When there is none (the
  // recording had no words, the message could not go, it went to be answered on screen only,
  // the turn is over), there is nothing for them to say.
  useEffect(() => {
    if (!transcribing && !(agent.busy && spokenTurn.current)) lines.tell({ type: 'over' })
  }, [transcribing, agent.busy, lines])
  // A connection that is lost ends a conversation: at once when a turn was cut off by it.
  const link = useRef({ open: false, busy: false })
  useEffect(() => {
    const event = connectionEvent(link.current, agent.connection === 'open')
    link.current = { open: agent.connection === 'open', busy: agent.busy }
    if (event) dispatch(event)
  }, [agent.connection, agent.busy, dispatch])
  // A microphone that Axiom opened is not left open on a page nobody is looking at.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState !== 'visible') dispatch({ type: 'hidden' })
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [dispatch])
  // A file dropped beside the message box would make the browser leave Axiom to show that file.
  // The box takes its own drops first (Composer); everywhere else a dragged file is refused.
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'none'
    }
    window.addEventListener('dragover', refuse)
    window.addEventListener('drop', refuse)
    return () => {
      window.removeEventListener('dragover', refuse)
      window.removeEventListener('drop', refuse)
    }
  }, [])
  // Esc serves the voice first: while voice is doing anything, it ends that and leaves the
  // details panel alone. The rest of the time it closes the panel.
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (voiceBusy()) dispatch({ type: 'end' })
      else if (!historyOpen) setPanelOpen(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [historyOpen, voiceBusy, dispatch])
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
  // One status and one core. The core is centre screen on an empty chat, in the turn while one
  // runs and its working line is in view, and in the header the rest of the time, so the
  // messages keep the screen and the core is never scrolled out of sight.
  const presence = describePresence({
    connection: agent.connection,
    busy: agent.busy,
    modelReady: Boolean(qwen?.up) && !health.error,
    checking: !health.data && !health.error,
    turn: currentTurn,
    voice: transcribing ? 'transcribing' : recorder.state,
    countdown: recorder.countdown,
    sendsOnPause: recorder.sendsOnPause,
    speaking: speaker.speaking,
  })
  const place = corePlace(agent.turns.length, agent.busy, lineInView)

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
      <Sidebar sessions={sessions.data ?? []} activeId={agent.sessionId} busy={cannotLeave} open={historyOpen} error={sessionError ?? (sessions.error ? 'Couldn’t load your saved conversations. Please try again.' : null)} onToggle={() => setHistoryOpen((open) => !open)} onClose={() => setHistoryOpen(false)} onFiles={() => openPanel('workspace')} onSystem={() => openPanel('system')} onNew={newSession} onOpen={openSession} />
      <main className="conversation pane" aria-label="Conversation">
        <header className="conversation-header">
          <div className="conversation-heading">
            <h1>{agent.title}</h1>
            <p>
              <span className={`status-dot ${!health.error && qwen?.up ? 'positive' : 'neutral'}`} />{modelStatus}</p>
          </div>
          <AgentPresence presence={presence} showCore={place === 'header'} />
          <button aria-label={panelOpen ? 'Hide right panel' : 'Open details panel'} className={`preview-trigger secondary-button ${panelOpen ? 'is-active' : ''}`} onClick={() => panelOpen ? setPanelOpen(false) : setPanelOpen(true)} aria-controls="right-panel" aria-expanded={panelOpen}>
            <Icon name="panel" />
            <span>{panelOpen ? 'Hide details' : 'Details'}</span>
          </button>
        </header>
        <section ref={scrollRef} className="conversation-scroll" aria-label="Messages">
          <div className="message-column">{agent.turns.length === 0 ? <EmptyState presence={presence} suggestions={SUGGESTIONS} onPick={(text) => send(text)} disabled={offline || agent.busy} /> : agent.turns.map((turn, index) => {
            const running = agent.busy && index === agent.turns.length - 1
            return <TurnView key={`${agent.thread}-${index}`} turn={turn} running={running} presence={running ? presence : undefined} coreInLine={place === 'turn'} onLineSeen={setLineInView} onEdit={edit} onPreview={preview} onRespond={agent.respond} />
          })}</div>
        </section>
        <div className="composer-area"><Composer value={draft} onChange={typeDraft} onSend={() => send()} disabled={offline} busy={agent.busy} voice={{
          state: transcribing ? 'transcribing' : recorder.state,
          seconds: recorder.seconds,
          countdown: recorder.countdown,
          sendsOnPause: recorder.sendsOnPause,
          available: Boolean(health.data?.servers.voice.up) && !health.error,
          error: voiceError,
          onToggle: toggleVoice,
          speaking: speaker.speaking,
          replies: speaker.replies,
          choice: speaker.choice,
          onReplies: () => {
            const on = !speaker.replies
            speaker.setReplies(on)
            if (!on) dispatch({ type: 'muted' })
          },
          talking: talk.on,
          // End shows while voice is doing anything, when voice replies are on. With them off
          // there is no conversation to end, and Esc still stops a recording without sending it.
          ending: speaker.replies && (talk.on || recorder.state !== 'idle' || transcribing || speaker.speaking),
          onEnd: () => dispatch({ type: 'end' }),
        }} pictures={{
          held: attached.held,
          allowed: seeing.allowed,
          reason: seeing.reason,
          problem: attached.problem,
          sending,
          onAdd: addPictures,
          onRemove: attached.remove,
        }} />
        </div>
      </main>
      <RightPanel open={panelOpen} tab={panelTab} onTab={setPanelTab} onClose={() => setPanelOpen(false)} files={files.data ?? []} filesError={files.error} onRefresh={files.refresh} selectedFile={selectedFile} onPreview={preview} onEdit={edit} health={health.data} healthError={health.error} connection={agent.connection} lastDone={lastDone} memories={memory.data ?? []} memoryError={memory.error} onForget={forget} />
    </div>
  </div>
}
