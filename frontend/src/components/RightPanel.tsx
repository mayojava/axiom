import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { fileUrl } from '../lib/api'
import type { Memory, WorkspaceFile } from '../lib/types'
import { Icon } from './Icon'
import { MemoryList } from './MemoryList'
import { SystemStatus, type SystemStatusProps } from './SystemStatus'
import { Workspace } from './Workspace'

export type PanelTab = 'preview' | 'workspace' | 'memory' | 'system'
const TABS: PanelTab[] = ['preview', 'workspace', 'memory', 'system']
const TITLES = { preview: 'Preview', workspace: 'Workspace', memory: 'Memory', system: 'System status' }
type Props = SystemStatusProps & {
  memories: Memory[]
  memoryError: string | null
  onForget: (id: string) => Promise<void>
  open: boolean
  tab: PanelTab
  onTab: (tab: PanelTab) => void
  onClose: () => void
  files: WorkspaceFile[]
  filesError: string | null
  onRefresh: () => void
  selectedFile: string | null
  onPreview: (file: string) => void
  onEdit: (file: string) => void
}

export function RightPanel({ open, tab, onTab, onClose, files, filesError, onRefresh, selectedFile, onPreview, onEdit, memories, memoryError, onForget, ...system }: Props) {
  const panel = useRef<HTMLElement>(null)
  const [overlay, setOverlay] = useState(() => window.matchMedia('(max-width: 900px)').matches)
  const closeButton = useRef<HTMLButtonElement>(null)
  const focusBeforeOpen = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(open)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 900px)')
    const changed = () => setOverlay(media.matches)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [])
  useEffect(() => {
    if (open && !wasOpen.current) {
      focusBeforeOpen.current = document.activeElement as HTMLElement
      closeButton.current?.focus()
    }
    if (!open && wasOpen.current) focusBeforeOpen.current?.focus()
    wasOpen.current = open
  }, [open])
  useEffect(() => {
    if (!open || !overlay) return
    const element = panel.current
    if (element && !element.contains(document.activeElement)) closeButton.current?.focus()
    const trap = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab' || !element) return
      const controls = Array.from(element.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, textarea, select'))
        .filter(control => control.tabIndex >= 0 && control.getClientRects().length > 0)
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    element?.addEventListener('keydown', trap)
    return () => element?.removeEventListener('keydown', trap)
  }, [open, overlay])
  const previewFile = selectedFile ?? files.find((file) => file.kind === 'image')?.name ?? null
  const navigateTab = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length
    else if (event.key === 'ArrowLeft') next = (index + TABS.length - 1) % TABS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = TABS.length - 1
    else return
    event.preventDefault()
    onTab(TABS[next])
    document.getElementById(`tab-${TABS[next]}`)?.focus()
  }
  return <>
    {open && <button className="panel-scrim" onClick={onClose} aria-label="Dismiss side panel" tabIndex={-1} />}
    <aside ref={panel} id="right-panel" className="right-panel pane" hidden={!open} role={overlay ? 'dialog' : undefined} aria-modal={overlay ? true : undefined} aria-labelledby="right-panel-title">
      <header className="panel-heading">
        <h2 id="right-panel-title">{TITLES[tab]}</h2>
        <div className="panel-heading-actions">{tab === 'workspace' && <button className="icon-button" onClick={onRefresh} aria-label="Refresh workspace">
          <Icon name="refresh" />
        </button>}<button ref={closeButton} className="icon-button" onClick={onClose} aria-label="Close right panel">
            <Icon name="close" />
          </button>
        </div>
      </header>
      <div className="panel-tabs" role="tablist" aria-label="Side panel view">
        {TABS.map((item, index) => (
          <button key={item} role="tab" id={`tab-${item}`} aria-controls={`panel-${item}`} aria-selected={tab === item} tabIndex={tab === item ? 0 : -1} onClick={() => onTab(item)} onKeyDown={(event) => navigateTab(event, index)}>
            {item === 'system' ? 'System' : TITLES[item]}
          </button>
        ))}
      </div>
      <div className="panel-scroll">
        <section id="panel-preview" role="tabpanel" aria-labelledby="tab-preview" hidden={tab !== 'preview'}>
          <FilePreview key={previewFile} file={previewFile} files={files} onEdit={onEdit} onWorkspace={() => onTab('workspace')} />
        </section>
        <section id="panel-workspace" role="tabpanel" aria-labelledby="tab-workspace" hidden={tab !== 'workspace'}>
          <Workspace files={files} selectedFile={selectedFile} onPreview={onPreview} error={filesError} />
        </section>
        <section id="panel-memory" role="tabpanel" aria-labelledby="tab-memory" hidden={tab !== 'memory'}>
          <MemoryList memories={memories} error={memoryError} onForget={onForget} />
        </section>
        <section id="panel-system" role="tabpanel" aria-labelledby="tab-system" hidden={tab !== 'system'}>
          <SystemStatus {...system} />
        </section>
      </div>
    </aside>
  </>
}

function FilePreview({ file, files, onEdit, onWorkspace }: { file: string | null; files: WorkspaceFile[]; onEdit: (file: string) => void; onWorkspace: () => void }) {
  const [failed, setFailed] = useState(false)
  if (!file) return <div className="preview-empty">
    <Icon name="image" />
    <h3>A closer look.</h3>
    <p>Select an image in a conversation or your workspace to preview it here.</p>
    <button className="secondary-button" onClick={onWorkspace}>Browse workspace</button>
  </div>
  const meta = files.find((item) => item.name === file)
  const isImage = meta?.kind === 'image' || /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(file)
  return <div className="preview-content">
    <p className="section-kicker">Selected file</p>
    <h3 className="preview-filename">{file}</h3>{meta && <p className="empty-note">{meta.size < 1024 ? `${meta.size} B` : `${(meta.size / 1024).toFixed(1)} KB`}</p>}<div className="preview-stage">{isImage && !failed ? <a href={fileUrl(file)} target="_blank" rel="noreferrer" aria-label={`Open ${file} at full size`}>
      <img src={fileUrl(file)} alt={file} onError={() => setFailed(true)} />
    </a> : <div className="preview-fallback">
      <Icon name={isImage ? 'image' : 'file'} />
      <p>{failed ? 'Image preview unavailable.' : 'Open this file to view its contents.'}</p>
    </div>}</div>
    <div className="preview-actions">{isImage && <button className="secondary-button" onClick={() => onEdit(file)}>
      <Icon name="edit" />Edit</button>}<a className="secondary-button" href={fileUrl(file)} target="_blank" rel="noreferrer">
        <Icon name="external" />Open original</a>
    </div>
    <p className="sandbox-note">
      <Icon name="shield" />Sandboxed to ./workspace</p>
  </div>
}
