import { useState } from 'react'
import { argsSummary, duration } from '../lib/format'
import type { ToolCallEvent, ToolResultEvent } from '../lib/types'

/** One collapsible card in the trace: a tool call, and its result once it arrives. */
export function ToolStep({ call, result, waiting = false }: { call: ToolCallEvent; result?: ToolResultEvent; waiting?: boolean }) {
  const [open, setOpen] = useState(false)
  const running = !result
  const failed = result && !result.ok

  return (
    <div className="relative rounded-xl border border-edge well">
      <span className={`node ${failed ? 'failed' : ''}`} aria-hidden="true" />
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="tool-step-trigger w-full flex items-center gap-3 px-3 py-2.5 text-left min-w-0"
      >
        <span className={`text-ion font-mono transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true">
          ›
        </span>
        <span className="font-mono text-[12.5px] text-ion shrink-0">{call.name}</span>
        <span className="text-[13px] text-dim truncate flex-1 min-w-0">{argsSummary(call.args)}</span>
        {running ? (
          <span className={`flex items-center gap-1.5 font-mono text-[10.5px] shrink-0 ${waiting ? 'text-warn' : 'text-ion'}`}>
            <span className={`w-3 h-3 rounded-full border border-t-transparent spin ${waiting ? 'border-warn' : 'border-ion'}`} />
            {waiting ? 'needs approval' : 'running'}
          </span>
        ) : (
          <span className="tool-result-meta flex items-center gap-2 shrink-0">
            <span className="font-mono text-[11px] text-dim tabular-nums shrink-0">{duration(result.ms)}</span>
            <span className={`font-mono text-[10px] shrink-0 ${failed ? 'text-bad' : 'text-ok'}`}>{failed ? 'ERR' : 'OK'}</span>
          </span>
        )}
      </button>

      <div className={`step-body ${open ? 'open' : ''}`}>
        <div className="overflow-hidden">
          <div className="mx-3 mb-3 space-y-2">
            <pre className="rounded-lg p-3 font-mono text-xs leading-relaxed overflow-x-auto border border-edge code-surface whitespace-pre-wrap break-words">
              {JSON.stringify(call.args, null, 2)}
            </pre>
            {result && (
              <pre
                className={`rounded-lg p-3 font-mono text-xs leading-relaxed overflow-x-auto border code-surface whitespace-pre-wrap break-words ${
                  failed ? 'border-bad text-bad' : 'border-edge'
                }`}
              >
                <span className="text-dim">→ </span>
                {result.preview || '(empty)'}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
