// What Axiom's status says, and where its core sits on screen.
// No React and no DOM in here, so it can be tested with plain Node (see frontend/tests).
import type { Connection } from '../../hooks/useAgent'
import type { AgentEvent, ToolCallEvent, Turn } from '../types'
import { listeningDetail } from '../voice/wording'

export type CorePhase = 'idle' | 'listening' | 'speaking' | 'thinking' | 'working' | 'waiting' | 'offline'

/** The core is in exactly one place: centre screen, in the running turn, or in the header. */
export type CorePlace = 'centre' | 'turn' | 'header'

export type VoiceState = 'idle' | 'recording' | 'processing' | 'transcribing'

export type PresenceInput = {
  connection: Connection
  busy: boolean
  modelReady: boolean
  checking: boolean // the first health check has not come back yet
  turn?: Turn // the latest turn
  voice?: VoiceState
  countdown?: number | null // whole seconds before a pause sends the recording; null while nothing counts down
  sendsOnPause?: boolean // the recorder can hear a pause; without that, Stop is the only way to send
  speaking?: boolean // Axiom is saying its answer aloud
}

export type Presence = {
  phase: CorePhase
  label: string // the short status, e.g. "Thinking"
  detail: string // one sentence under it
  headline: string // what the working line leads with: the activity itself when a tool is running
  subject: string // what the running tool is acting on; '' when there is nothing to name
}

// What the screen shows while each tool runs. Axiom also says it aloud, in a turn you spoke (lib/voice/lines.ts).
export const ACTIVITY: Record<string, string> = {
  web_search: 'Searching the web.',
  read_page: 'Reading the source.',
  live_scores: 'Checking scores and results.',
  generate_image: 'Creating your image.',
  list_dir: 'Exploring your workspace.',
  read_file: 'Reading your file.',
  write_file: 'Writing your file.',
  run_python: 'Running your code.',
  remember: 'Saving that to memory.',
  transcribe_audio: 'Transcribing your recording.',
}

export function hasPendingApproval(turn?: Turn) {
  const answered = new Set(turn?.events.filter((event) => event.type === 'approval_result').map((event) => event.id))
  return Boolean(turn?.events.some((event) => event.type === 'approval_request' && !answered.has(event.id)))
}

/** The most recent tool call that has not returned yet. */
function runningCall(turn?: Turn) {
  const finished = new Set(turn?.events.filter((event) => event.type === 'tool_result').map((event) => event.id))
  return turn?.events.filter((event): event is ToolCallEvent => event.type === 'tool_call' && !finished.has(event.id)).at(-1)
}

const plain = (phase: CorePhase, label: string, detail: string): Presence => ({ phase, label, detail, headline: label, subject: '' })

/** The first condition that holds wins, so a lost connection outranks a running turn, which outranks a recording. */
export function describePresence({ connection, busy, modelReady, checking, turn, voice = 'idle', countdown = null, sendsOnPause = false, speaking = false }: PresenceInput): Presence {
  if (connection !== 'open') {
    return plain('offline', connection === 'connecting' ? 'Connecting' : 'Agent offline', 'Connecting to the agent server…')
  }
  if (busy) {
    if (hasPendingApproval(turn)) return plain('waiting', 'Approval needed', 'Review the request in your conversation to continue.')
    const running = runningCall(turn)
    if (!running) return plain('thinking', 'Thinking', 'Making the connections.')
    // Object.hasOwn, because a tool the model makes up may be named "toString" or "constructor".
    const detail = Object.hasOwn(ACTIVITY, running.name) ? ACTIVITY[running.name] : 'Working on your request.'
    return { phase: 'working', label: 'Intelligence active', detail, headline: detail.replace(/\.$/, ''), subject: subjectOf(running) }
  }
  // After a running turn, so that a request for approval shows while Axiom says it needs one;
  // before listening, because the microphone is never open while Axiom speaks.
  if (speaking) return plain('speaking', 'Speaking', 'Saying the answer aloud.')
  if (voice === 'recording') return plain('listening', 'Listening', listeningDetail(sendsOnPause, countdown))
  if (voice === 'processing' || voice === 'transcribing') return plain('thinking', 'Transcribing', 'Turning your voice into text.')
  if (!modelReady) {
    return checking
      ? plain('offline', 'Checking services', 'Checking your local intelligence engine…')
      : plain('offline', 'Model not available', 'Open System status to check your model connection.')
  }
  return plain('idle', 'Intelligence ready', 'Ready for your next move.')
}

/**
 * Where the core is. With messages on screen it is in the running turn's working line while that
 * line is in view, and in the header the rest of the time: when nothing is running, and when a
 * long turn has scrolled its working line away. So it is always somewhere you can see it.
 */
export function corePlace(turnCount: number, busy: boolean, lineInView = true): CorePlace {
  if (turnCount === 0) return 'centre'
  return busy && lineInView ? 'turn' : 'header'
}

const SUBJECT_LIMIT = 120
const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** What a tool call is acting on, as one short line: the query, the file, the page. '' when it has nothing to name. */
export function subjectOf(call: { name: string; args: Record<string, unknown> }): string {
  // Arguments come from the model: anything but named values (nothing, a text, a list) names nothing.
  const args = typeof call.args === 'object' && call.args !== null && !Array.isArray(call.args) ? call.args : {}
  let subject: string
  switch (call.name) {
    case 'web_search':
      subject = text(args.query)
      break
    case 'read_page':
      subject = text(args.url).replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '')
      break
    case 'live_scores':
      subject = text(args.league) ? `${text(args.league)} · ${text(args.date) || 'today'}` : ''
      break
    case 'generate_image':
      subject = text(args.prompt)
      break
    case 'list_dir':
      subject = text(args.path) || 'workspace'
      break
    case 'read_file':
    case 'write_file':
    case 'transcribe_audio':
      subject = text(args.path)
      break
    case 'run_python':
      subject = text(args.code).split('\n').find((line) => line.trim()) ?? ''
      break
    case 'remember':
      subject = text(args.fact)
      break
    default:
      subject = Object.values(args).find((value): value is string => typeof value === 'string') ?? ''
  }
  const clean = subject.replace(/\s+/g, ' ').trim()
  return clean.length > SUBJECT_LIMIT ? `${clean.slice(0, SUBJECT_LIMIT - 1)}…` : clean
}

const IMPULSE: Partial<Record<AgentEvent['type'], number>> = {
  answer: 1,
  image: 0.8,
  tool_call: 0.6,
  approval_request: 0.5,
  tool_result: 0.45,
  error: 0.3,
}

/** How hard an event from the agent should hit the core, from 0 (not at all) to 1. */
export function impulseOf(event: AgentEvent): number {
  return IMPULSE[event.type] ?? 0
}

/** How much of the conversation has been taken in, for telling news from history. */
export type Seen = { turns: number; events: number; live: boolean }

export const NOTHING_SEEN: Seen = { turns: 0, events: 0, live: false }

/**
 * The events that have arrived since `seen`, and what has now been seen. Only events added to a
 * turn that was being watched while it ran are news; a conversation that is reopened, or switched
 * to, is history. The end of a turn arrives together with `busy` turning false, so the turn counts
 * as watched if it was running last time.
 */
export function newsSince(seen: Seen, turns: readonly Turn[], busy: boolean): { news: AgentEvent[]; seen: Seen } {
  const events = turns.at(-1)?.events ?? []
  const news = seen.live && seen.turns === turns.length ? events.slice(seen.events) : []
  if (turns.length === 0) return { news, seen: NOTHING_SEEN }
  return { news, seen: { turns: turns.length, events: events.length, live: busy } }
}
