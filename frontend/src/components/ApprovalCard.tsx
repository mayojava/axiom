import { useState } from 'react'
import type { ApprovalRequestEvent } from '../lib/types'

type Props = { req: ApprovalRequestEvent; onRespond: (id: string, approved: boolean) => void }

/** Shows exactly what a risky tool wants to do, and waits for Run or Deny. */
export function ApprovalCard({ req, onRespond }: Props) {
  const [sent, setSent] = useState<null | boolean>(null)
  const answer = (approved: boolean) => {
    setSent(approved)
    onRespond(req.id, approved)
  }

  const title =
    req.name === 'run_python'
      ? 'Run this Python code?'
      : req.name === 'write_file'
        ? `Write ${String(req.args.path ?? 'a file')}?`
        : `Allow ${req.name}?`
  const body =
    typeof req.args.code === 'string'
      ? req.args.code
      : typeof req.args.content === 'string'
        ? req.args.content
        : JSON.stringify(req.args, null, 2)

  return (
    <div className="mt-4 rounded-xl border border-warn well p-4" role="region" aria-label="Approval needed">
      <div className="flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-warn blink" />
        <span className="hud-label text-warn">approval needed</span>
      </div>
      <div className="mt-1 text-[14px]">{title}</div>
      <pre className="mt-2 max-h-72 overflow-auto rounded-lg border border-edge code-surface p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
        {body}
      </pre>
      <div className="mt-3 flex items-center justify-end gap-2">
        {sent !== null && <span className="hud-label mr-auto">{sent ? 'running…' : 'denied'}</span>}
        <button
          disabled={sent !== null}
          onClick={() => answer(false)}
          className="rounded-lg border border-edge px-3 py-1.5 text-sm hover:bg-glass-hi disabled:opacity-40"
        >
          Deny
        </button>
        <button
          disabled={sent !== null}
          onClick={() => answer(true)}
          autoFocus
          className="approval-run rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-40"
        >
          Run
        </button>
      </div>
    </div>
  )
}
