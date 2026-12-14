import { useState, type ReactNode } from 'react'
import { duration } from '../lib/format'
import type { DoneEvent, ToolCallEvent, ToolResultEvent } from '../lib/types'

// How each tool is counted in the one-line summary: [singular, plural]
const NOUNS: Record<string, [string, string]> = {
  web_search: ['search', 'searches'],
  read_page: ['page read', 'pages read'],
  live_scores: ['score check', 'score checks'],
  generate_image: ['image', 'images'],
  list_dir: ['folder listed', 'folders listed'],
  read_file: ['file read', 'files read'],
  write_file: ['file written', 'files written'],
  run_python: ['script run', 'scripts run'],
  remember: ['fact remembered', 'facts remembered'],
  transcribe_audio: ['recording transcribed', 'recordings transcribed'],
}

type Props = {
  calls: ToolCallEvent[]
  results: Map<string, ToolResultEvent>
  done: DoneEvent | null
  running: boolean
  children: ReactNode // the full trace, shown while running or when expanded
}

/** While the agent works, show every step. Once it's done, fold the steps into one line. */
export function MissionLog({ calls, results, done, running, children }: Props) {
  const [open, setOpen] = useState(false)
  if (calls.length === 0) return null
  if (running) return <>{children}</>

  const counts = new Map<string, number>()
  let failed = 0
  for (const c of calls) {
    if (results.get(c.id)?.ok === false) failed++
    else counts.set(c.name, (counts.get(c.name) ?? 0) + 1)
  }
  const parts = [...counts].map(([name, n]) => {
    const [one, many] = NOUNS[name] ?? [name, name]
    return `${n} ${n === 1 ? one : many}`
  })
  if (failed) parts.push(`${failed} failed`)

  return (
    <div className="space-y-2">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 rounded-xl border border-edge well px-3 py-2 text-left hover:bg-glass-hi transition-colors"
      >
        <span className={`text-ion font-mono transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true">
          ›
        </span>
        <span className="font-mono text-[12px] truncate flex-1 min-w-0">{parts.join(' · ')}</span>
        <span className="hidden sm:flex items-center gap-[3px]" aria-hidden="true">
          {calls.map((c) => (
            <span
              key={c.id}
              title={c.name}
              className={`w-2 h-2 rounded-full ${results.get(c.id)?.ok === false ? 'bg-bad' : 'bg-ion'}`}
            />
          ))}
        </span>
        {done && <span className="font-mono text-[11px] text-dim tabular-nums shrink-0">{duration(done.ms)}</span>}
      </button>
      {open && children}
    </div>
  )
}
