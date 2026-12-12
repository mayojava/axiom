import { fileUrl } from '../lib/api'
import { ago } from '../lib/format'
import type { WorkspaceFile } from '../lib/types'

export function Workspace({ files, onRefresh }: { files: WorkspaceFile[]; onRefresh: () => void }) {
  const images = files.filter((f) => f.kind === 'image').slice(0, 6)
  const others = files.filter((f) => f.kind === 'file')

  return (
    <aside className="pane hidden lg:flex w-72 shrink-0 flex-col rounded-2xl min-h-0">
      <div className="px-4 pt-5 pb-3 flex items-start justify-between">
        <div>
          <h2 className="font-hud text-[12px] tracking-[.22em]">WORKSPACE</h2>
          <div className="font-mono text-[11px] text-dim mt-1">./workspace · {files.length} files</div>
        </div>
        <button onClick={onRefresh} className="hud-label hover:text-ion" aria-label="Refresh workspace">
          ↻
        </button>
      </div>

      <div className="px-4">
        <div className="hud-label mb-2">renders</div>
        {images.length === 0 ? (
          <p className="text-[13px] text-dim">Images the agent makes appear here.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {images.map((f, i) => (
              <a
                key={f.name}
                href={fileUrl(f.name)}
                target="_blank"
                rel="noreferrer"
                title={f.name}
                className={`block aspect-square rounded-lg overflow-hidden border ${i === 0 ? 'ring-glow border-transparent' : 'border-edge'}`}
              >
                <img src={fileUrl(f.name)} alt={f.name} className="w-full h-full object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="px-4 mt-6 flex-1 min-h-0 overflow-y-auto">
        <div className="hud-label mb-2">files</div>
        {others.length === 0 && <p className="text-[13px] text-dim">No text files yet.</p>}
        <ul className="text-[13px]">
          {others.map((f) => (
            <li key={f.name} className="py-2 flex justify-between gap-2 border-b border-edge last:border-0">
              <a href={fileUrl(f.name)} target="_blank" rel="noreferrer" className="font-mono truncate hover:text-ion">
                {f.name}
              </a>
              <span className="font-mono text-[11px] text-dim shrink-0">{ago(f.modified)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="m-3 rounded-xl border border-edge p-3 font-mono text-[11px] text-dim well">
        <span className="text-ok">●</span> sandboxed to ./workspace
      </div>
    </aside>
  )
}
