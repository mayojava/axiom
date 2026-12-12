// Rich blocks the agent can choose to write: a fenced code block whose language is
// stat, compare or steps, with JSON inside. The system prompt (backend/app/agent/propmts.py)
// teaches the model these shapes. Anything that doesn't match falls back to plain text.
import type { ReactNode } from 'react'

type Tone = 'ion' | 'ok' | 'warn' | 'bad'
const TONE: Record<Tone, string> = { ion: 'text-ion glow', ok: 'text-ok', warn: 'text-warn', bad: 'text-bad' }

const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

function StatBlock({ d }: { d: Record<string, unknown> }) {
  if (!isStr(d.value)) return null
  const tone = (d.tone as Tone) in TONE ? (d.tone as Tone) : 'ion'
  return (
    <div className="rounded-xl border border-edge well px-4 py-3.5">
      {isStr(d.label) && <div className="hud-label">{d.label}</div>}
      <div className="flex items-baseline gap-x-4 gap-y-1 flex-wrap mt-1">
        <span className={`font-mono text-[32px] leading-tight font-medium tabular-nums ${TONE[tone]}`}>{d.value}</span>
        {isStr(d.detail) && <span className="text-dim text-[14px]">{d.detail}</span>}
      </div>
    </div>
  )
}

type CompareItem = { name: string; value: string; note?: string; tag?: string }

function CompareBlock({ d }: { d: Record<string, unknown> }) {
  const items = Array.isArray(d.items)
    ? (d.items as CompareItem[]).filter((i) => i && isStr(i.name) && isStr(i.value)).slice(0, 4)
    : []
  if (items.length < 2) return null
  const best = typeof d.best === 'number' ? d.best : -1
  return (
    <div>
      {isStr(d.title) && <div className="hud-label mb-2">{d.title}</div>}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(150px, 1fr))` }}>
        {items.map((it, i) => (
          <div key={i} className={`rounded-xl border px-3 py-2.5 well min-w-0 ${i === best ? 'border-ion ring-glow' : 'border-edge'}`}>
            <div className={`hud-label ${i === best ? 'text-ion' : ''}`}>{it.tag || (i === best ? 'best' : ' ')}</div>
            <div className="text-[14px] mt-0.5 truncate">{it.name}</div>
            <div className={`font-mono text-[18px] tabular-nums break-words ${i === best ? 'text-ion' : ''}`}>{it.value}</div>
            {isStr(it.note) && <div className="text-[12px] text-dim mt-1">{it.note}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

type Step = string | { title: string; detail?: string }

function StepsBlock({ d }: { d: Record<string, unknown> }) {
  const steps = Array.isArray(d.steps)
    ? (d.steps as Step[]).filter((s) => isStr(s) || (s && isStr((s as { title: string }).title)))
    : []
  if (steps.length < 2) return null
  return (
    <div className="rounded-xl border border-edge well px-4 py-3.5">
      {isStr(d.title) && <div className="hud-label mb-3">{d.title}</div>}
      <ol className="trace space-y-3">
        {steps.map((s, i) => {
          const title = typeof s === 'string' ? s : s.title
          const detail = typeof s === 'string' ? undefined : s.detail
          return (
            <li key={i} className="relative">
              <span className="node" style={{ top: 6 }} aria-hidden="true" />
              <span className="font-mono text-[11px] text-ion mr-2">{String(i + 1).padStart(2, '0')}</span>
              <span className="text-[14.5px]">{title}</span>
              {detail && <div className="text-[13px] text-dim mt-0.5">{detail}</div>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

const BLOCKS: Record<string, (p: { d: Record<string, unknown> }) => ReactNode> = {
  stat: StatBlock,
  compare: CompareBlock,
  steps: StepsBlock,
}

export const isBlockLanguage = (lang: string) => lang in BLOCKS

/**
 * Render a rich block, or null if the JSON is broken or the wrong shape.
 * A plain function, not a component, so the caller can see the null and fall back.
 */
export function renderBlock(lang: string, source: string): ReactNode | null {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  // Called as a plain function (the blocks use no hooks) so we can see when one returns null.
  const out = BLOCKS[lang]({ d: data as Record<string, unknown> })
  return out ? <div className="my-1">{out}</div> : null
}
