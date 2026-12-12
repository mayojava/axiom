import type { Source, SourceStatus } from '../../lib/citations'

const STATUS: Record<SourceStatus, { label: string; color: string }> = {
  read: { label: 'read in full', color: 'text-ok' },
  failed: { label: "couldn't open", color: 'text-bad' },
  cited: { label: 'from search', color: 'text-dim' },
}

/** The numbered source list under an answer. */
export function Sources({ sources }: { sources: Source[] }) {
  return (
    <div className="mt-5">
      <div className="hud-label mb-2">sources · {sources.length}</div>
      <ol className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
        {sources.map((s) => (
          <li key={s.n} className="min-w-0">
            <a
              href={s.url}
              target="_blank"
              rel="noreferrer"
              title={s.url}
              className="flex items-start gap-2 rounded-xl border border-edge well px-3 py-2 hover:bg-glass-hi hover:ring-glow transition"
            >
              <span className="cite !ml-0 shrink-0 mt-0.5">{s.n}</span>
              <span className="min-w-0">
                <span className="block text-[13px] truncate">{s.label}</span>
                <span className="block font-mono text-[10.5px] text-dim truncate">
                  {s.domain} · <span className={STATUS[s.status].color}>{STATUS[s.status].label}</span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  )
}
