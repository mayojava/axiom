import { useMemo } from 'react'
import { pageReads } from '../lib/citations'
import { duration } from '../lib/format'
import type { AgentEvent, ApprovalRequestEvent, DoneEvent, ToolCallEvent, ToolResultEvent, Turn } from '../lib/types'
import { Answer } from './answer/Answer'
import { ApprovalCard } from './ApprovalCard'
import { ImageCard, ImagePlaceholder } from './ImageCard'
import { MissionLog } from './MissionLog'
import { ToolStep } from './ToolStep'
import { Logo } from './Brand'
import { Icon } from './Icon'

type Props = {
  turn: Turn
  running: boolean
  onEdit: (file: string) => void
  onPreview: (file: string) => void
  onRespond: (id: string, approved: boolean) => void
}

/** One exchange: the user's message, then the agent's trace, images and answer. */
export function TurnView({ turn, running, onEdit, onPreview, onRespond }: Props) {
  const { calls, results, images, answers, errors, done, requests, answered } = useMemo(
    () => group(turn.events),
    [turn.events],
  )
  const reads = useMemo(() => pageReads(calls, results), [calls, results])
  const imageRunning = running && calls.some((c) => c.name === 'generate_image' && !results.has(c.id))
  const pending = running ? requests.filter((r) => !answered.has(r.id)) : []
  const waitingIds = new Set(pending.map((r) => r.id))

  return (
    <div className="space-y-7">
      <UserMessage text={turn.user} />

      <div>
        <div className="assistant-heading">
          <Logo spinning={running && pending.length === 0} /><strong>Axiom</strong>
          {done ? (
            <span className="hud-label">
              {calls.length} tool{calls.length === 1 ? '' : 's'} · {duration(done.ms)} · {done.tokens} tokens
            </span>
          ) : pending.length ? (
            <span className="hud-label text-warn blink">waiting for you</span>
          ) : running ? (
            <span className="hud-label blink">{calls.length ? 'working' : 'thinking'}</span>
          ) : null}
        </div>

        <div className="assistant-content">
          <MissionLog calls={calls} results={results} done={done} running={running}>
            <div className="trace space-y-2">
              {calls.map((c) => (
                <ToolStep key={c.id} call={c} result={results.get(c.id)} waiting={waitingIds.has(c.id)} />
              ))}
            </div>
          </MissionLog>

          {/* Outside the mission log so it's always visible while the agent waits */}
          {pending.map((r) => (
            <ApprovalCard key={r.id} req={r} onRespond={onRespond} />
          ))}

          {answers.map((text, i) => (
            <Answer key={i} text={text} reads={reads} />
          ))}

          {(images.length > 0 || imageRunning) && (
            <div className="mt-4 space-y-3">
              {images.map((f) => (
                <ImageCard key={f} file={f} onEdit={onEdit} onPreview={onPreview} />
              ))}
              {imageRunning && <ImagePlaceholder />}
            </div>
          )}

          {errors.map((m, i) => (
            <p key={i} role="alert" className="mt-4 rounded-xl border border-bad px-3 py-2 text-sm text-bad font-mono">
              {m}
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="user-message">
      <div className="user-message-label"><Icon name="user" /><span>You</span></div>
      <div className="user-message-body">{text}</div>
    </div>
  )
}

/** Sort a turn's flat event list into the pieces the view draws. */
function group(events: AgentEvent[]) {
  const calls: ToolCallEvent[] = []
  const results = new Map<string, ToolResultEvent>()
  const images: string[] = []
  const answers: string[] = []
  const errors: string[] = []
  const requests: ApprovalRequestEvent[] = []
  const answered = new Map<string, boolean>()
  let done: DoneEvent | null = null

  for (const ev of events) {
    switch (ev.type) {
      case 'tool_call':
        calls.push(ev)
        break
      case 'tool_result':
        results.set(ev.id, ev)
        break
      case 'image':
        if (!images.includes(ev.file)) images.push(ev.file)
        break
      case 'answer':
        if (ev.text.trim()) answers.push(ev.text)
        break
      case 'error':
        errors.push(ev.message)
        break
      case 'approval_request':
        requests.push(ev)
        break
      case 'approval_result':
        answered.set(ev.id, ev.approved)
        break
      case 'done':
        done = ev
        break
    }
  }
  return { calls, results, images, answers, errors, done, requests, answered }
}
