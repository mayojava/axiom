import { useMemo, useState } from 'react'
import { fileUrl } from '../lib/api'
import { pageReads } from '../lib/citations'
import type { Presence } from '../lib/core/presence'
import { duration } from '../lib/format'
import type { AgentEvent, ApprovalRequestEvent, DoneEvent, ToolCallEvent, ToolResultEvent, Turn } from '../lib/types'
import { Answer } from './answer/Answer'
import { ApprovalCard } from './ApprovalCard'
import { ImageCard, ImagePlaceholder } from './ImageCard'
import { MissionLog } from './MissionLog'
import { ToolStep } from './ToolStep'
import { WorkingLine } from './WorkingLine'
import { Logo } from './Brand'
import { Icon } from './Icon'

type Props = {
  turn: Turn
  running: boolean
  presence?: Presence // what Axiom is doing; given only for the turn that is running
  coreInLine?: boolean // the core is in this turn's working line, not docked in the header
  onLineSeen?: (inView: boolean) => void // told when the working line scrolls into or out of view
  onEdit: (file: string) => void
  onPreview: (file: string) => void
  onRespond: (id: string, approved: boolean) => void
}

/** One exchange: the user's message, then the agent's trace, images and answer. */
export function TurnView({ turn, running, presence, coreInLine = true, onLineSeen = ignore, onEdit, onPreview, onRespond }: Props) {
  // A turn that was running when it first appeared is one the user is watching: its answer
  // rises into place. Turns from a reopened conversation are simply there.
  const [live] = useState(running)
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
      <UserMessage text={turn.user} pictures={turn.pictures} onPreview={onPreview} />

      <div>
        <div className="assistant-heading">
          <Logo spinning={running && pending.length === 0} /><strong>Axiom</strong>
          {done ? (
            <span className="hud-label">
              {calls.length} tool{calls.length === 1 ? '' : 's'} · {duration(done.ms)} · {done.tokens} tokens
            </span>
          ) : pending.length ? (
            <span className="hud-label text-warn blink">waiting for you</span>
          ) : null}
        </div>

        <div className="assistant-content">
          {running && presence && <WorkingLine presence={presence} started={turn.started} showCore={coreInLine} onSeen={onLineSeen} />}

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
            <div key={i} className={live ? 'is-arriving' : undefined}>
              <Answer text={text} reads={reads} />
            </div>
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

const ignore = () => {}

/** What you sent: the pictures that went with it, then its words. Either may be missing, never both. */
function UserMessage({ text, pictures = [], onPreview }: { text: string; pictures?: string[]; onPreview: (file: string) => void }) {
  return (
    <div className="user-message">
      <div className="user-message-label"><Icon name="user" /><span>You</span></div>
      {pictures.length > 0 && (
        <ul className="user-pictures" aria-label="Pictures sent with this message">
          {pictures.map((file, index) => (
            <li key={`${index} ${file}`}><UserPicture file={file} number={index + 1} onPreview={onPreview} /></li>
          ))}
        </ul>
      )}
      {text && <div className="user-message-body">{text}</div>}
    </div>
  )
}

/** One picture of a message: a thumbnail that opens it in the panel, or a line saying it is gone. */
function UserPicture({ file, number, onPreview }: { file: string; number: number; onPreview: (file: string) => void }) {
  // A picture can be deleted from the workspace after it was sent. The conversation still names it.
  const [gone, setGone] = useState(false)
  if (gone) return <span className="user-picture is-gone" title={file}>Picture {number} is no longer in the workspace</span>
  return (
    <button type="button" className="user-picture" onClick={() => onPreview(file)} aria-label={`Open picture ${number}, ${file}`} title={file}>
      <img src={fileUrl(file)} alt={`Picture ${number} sent with this message`} loading="lazy" onError={() => setGone(true)} />
    </button>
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
