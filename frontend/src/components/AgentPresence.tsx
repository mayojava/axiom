import type { Connection } from '../hooks/useAgent'
import type { Turn } from '../lib/types'
import { VoiceOrb, type OrbPhase } from './VoiceOrb'

const ACTIVITY: Record<string, string> = {
  web_search: 'Searching the web.',
  read_page: 'Reading the source.',
  live_scores: 'Checking scores and results.',
  generate_image: 'Creating your image.',
  list_dir: 'Exploring your workspace.',
  read_file: 'Reading your file.',
  write_file: 'Writing your file.',
  run_python: 'Running your code.',
}

export function hasPendingApproval(turn?: Turn) {
  const approvals = new Set(turn?.events.filter(event => event.type === 'approval_result').map(event => event.id))
  return Boolean(turn?.events.some(event => event.type === 'approval_request' && !approvals.has(event.id)))
}

type Props = { connection: Connection; busy: boolean; modelReady: boolean; checking: boolean; turn?: Turn }

export function AgentPresence({ connection, busy, modelReady, checking, turn }: Props) {
  let phase: OrbPhase = 'idle'
  let label = 'Intelligence ready'
  let detail = 'Ready for your next move.'
  const results = new Set(turn?.events.filter(event => event.type === 'tool_result').map(event => event.id))
  const waiting = busy && hasPendingApproval(turn)
  const active = turn?.events.filter(event => event.type === 'tool_call' && !results.has(event.id)).at(-1)

  if (connection !== 'open') {
    phase = 'offline'
    label = connection === 'connecting' ? 'Connecting' : 'Agent offline'
    detail = 'Connecting to the agent server…'
  } else if (waiting) {
    phase = 'waiting'
    label = 'Approval needed'
    detail = 'Review the request in your conversation to continue.'
  } else if (busy) {
    phase = active ? 'working' : 'thinking'
    label = active ? 'Intelligence active' : 'Thinking'
    detail = active?.type === 'tool_call' ? ACTIVITY[active.name] ?? 'Working on your request.' : 'Making the connections.'
  } else if (!modelReady) {
    phase = 'offline'
    label = checking ? 'Checking services' : 'Model not available'
    detail = checking ? 'Checking your local intelligence engine…' : 'Open System status to check your model connection.'
  }

  return <div className={`agent-presence presence-${phase}`} aria-label="Axiom status" title={`${label} — ${detail}`}>
    <VoiceOrb phase={phase} />
    <div className="presence-copy" role="status" aria-live="polite">
      <div className="presence-label"><span className="status-dot" />{label}</div>
      <p>{detail}</p>
    </div>
  </div>
}
