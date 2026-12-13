import { fileUrl } from '../lib/api'
import { Icon } from './Icon'

/** A generated image, with actions to open it or start an edit from it. */
export function ImageCard({ file, onEdit, onPreview }: { file: string; onEdit: (file: string) => void; onPreview: (file: string) => void }) {
  const url = fileUrl(file)
  return (
    <figure className="image-card">
      <button className="image-preview-button" onClick={() => onPreview(file)} aria-label={`Preview ${file}`}>
        <img src={url} alt={`Generated image ${file}`} loading="lazy" />
      </button>
      <figcaption>
        <span className="image-filename" title={file}>{file}</span>
        <button onClick={() => onEdit(file)} className="secondary-button">
          <Icon name="edit" />Edit
        </button>
        <a href={url} target="_blank" rel="noreferrer" className="secondary-button">
          <Icon name="external" />Open
        </a>
      </figcaption>
    </figure>
  )
}

/** Shown while generate_image is running. */
export function ImagePlaceholder() {
  return (
    <div className="image-placeholder scan" role="status">
      <span className="hud-label blink"><Icon name="image" />Rendering · Ideogram 4.6</span>
    </div>
  )
}
