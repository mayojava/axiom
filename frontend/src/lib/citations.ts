import type { ToolCallEvent, ToolResultEvent } from './types'

export type SourceStatus = 'read' | 'failed' | 'cited'
export type Source = { n: number; url: string; label: string; domain: string; status: SourceStatus }

// A markdown link [text](https://...) OR a bare https://... address.
const LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)<>\]]+)/g

/** Compare URLs loosely: ignore a trailing slash and a #fragment. */
export const normUrl = (u: string) => u.replace(/#.*$/, '').replace(/\/+$/, '')

export const domainOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return u
  }
}

/** Which page URLs read_page opened, and which failed, in this turn. */
export function pageReads(calls: ToolCallEvent[], results: Map<string, ToolResultEvent>) {
  const ok = new Set<string>()
  const failed = new Set<string>()
  for (const c of calls) {
    if (c.name !== 'read_page' || typeof c.args.url !== 'string') continue
    const r = results.get(c.id)
    if (!r) continue
    ;(r.ok ? ok : failed).add(normUrl(c.args.url))
  }
  return { ok, failed }
}

/** Number every distinct link in the answer, in the order it first appears. */
export function collectSources(text: string, reads: { ok: Set<string>; failed: Set<string> }): Source[] {
  const seen = new Map<string, Source>()
  for (const m of text.matchAll(LINK)) {
    const url = (m[2] ?? m[3]).replace(/[.,;:!?]+$/, '')
    const key = normUrl(url)
    if (seen.has(key)) continue
    const status: SourceStatus = reads.ok.has(key) ? 'read' : reads.failed.has(key) ? 'failed' : 'cited'
    seen.set(key, { n: seen.size + 1, url, label: m[1] ?? domainOf(url), domain: domainOf(url), status })
  }
  return [...seen.values()]
}
