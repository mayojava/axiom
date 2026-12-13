import { fileUrl } from '../lib/api'
import { ago } from '../lib/format'
import type { WorkspaceFile } from '../lib/types'
import { Icon } from './Icon'

export function Workspace({ files, selectedFile, onPreview, error }: { files: WorkspaceFile[]; selectedFile: string | null; onPreview: (file: string) => void; error: string | null }) {
  const images = files.filter((file) => file.kind === 'image').slice(0, 6)
  const others = files.filter((file) => file.kind === 'file')
  return <div className="workspace-content">
    <p className="workspace-path">./workspace · {files.length} {files.length === 1 ? 'file' : 'files'}</p>{error && <p className="inline-error" role="status">Couldn’t refresh the workspace. Showing available files.</p>}<section>
      <h3>Renders</h3>{images.length === 0 ? <div className="workspace-empty">
        <Icon name="image" />
        <p>Images Axiom creates will appear here.</p>
      </div> : <div className="render-grid">{images.map((file, i) => <figure key={file.name}>
        <a className={`render-thumbnail ${selectedFile === file.name || (!selectedFile && i === 0) ? 'selected' : ''}`} href={fileUrl(file.name)} target="_blank" rel="noreferrer" onClick={(event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onPreview(file.name) } }} aria-label={`Preview ${file.name}`}>
          <img src={fileUrl(file.name)} alt={file.name} loading="lazy" />
        </a>
        <figcaption>
          <a href={fileUrl(file.name)} target="_blank" rel="noreferrer" title={file.name}>{file.name}</a>
          <span>{ago(file.modified)}</span>
        </figcaption>
      </figure>)}</div>}</section>
    <section className="workspace-files">
      <h3>Files</h3>{others.length === 0 ? <p className="empty-note">No text files yet.</p> : <ul>{others.map((file) => <li key={file.name}>
        <Icon name="file" />
        <a href={fileUrl(file.name)} target="_blank" rel="noreferrer" title={file.name}>{file.name}</a>
        <time>{ago(file.modified)}</time>
      </li>)}</ul>}</section>
    <p className="sandbox-note">
      <Icon name="shield" />Sandboxed to ./workspace</p>
  </div>
}
