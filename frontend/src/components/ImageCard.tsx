import { fileUrl } from '../lib/api'

/** A generated image, with actions to open it or start an edit from it. */
export function ImageCard({ file, onEdit }: { file: string; onEdit: (file: string) => void }) {
  const url = fileUrl(file)
  return (
    <figure className="brackets rounded-xl overflow-hidden border border-edge max-w-xl">
      <a href={url} target="_blank" rel="noreferrer">
        <img src={url} alt={`Generated image ${file}`} className="block w-full h-auto bg-black/40" loading="lazy" />
      </a>
      <figcaption className="flex items-center gap-2 px-3 py-2 border-t border-edge well">
        <span className="font-mono text-[11px] text-dim truncate flex-1">{file}</span>
        <button onClick={() => onEdit(file)} className="rounded-md px-2 py-1 text-xs hover:bg-glass-hi">
          Edit
        </button>
        <a href={url} target="_blank" rel="noreferrer" className="rounded-md px-2 py-1 text-xs hover:bg-glass-hi">
          Open
        </a>
      </figcaption>
    </figure>
  )
}

/** Shown while generate_image is running. */
export function ImagePlaceholder() {
  return (
    <div className="brackets scan rounded-xl border border-edge max-w-xl aspect-[3/1] grid place-items-center well">
      <span className="hud-label blink">rendering · ideogram 4.6</span>
    </div>
  )
}
