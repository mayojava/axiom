import type { Connection } from '../hooks/useAgent'
import { duration } from '../lib/format'
import { picturesNote } from '../lib/pictures'
import type { DoneEvent, Health, ServerStatus } from '../lib/types'
import { speechRow } from '../lib/voice/voices'
import { Icon, type IconName } from './Icon'

export type SystemStatusProps = { health: Health | null; healthError: string | null; connection: Connection; lastDone: DoneEvent | null }

export function SystemStatus({ health, healthError, connection, lastDone }: SystemStatusProps) {
  return <div className="system-content">
    <div className="section-heading">
      <h3>Local services</h3>{healthError && health && <span>Last known status</span>}</div>
    <div className="server-list">
      <ServerRow name="Qwen4 35B-A3B" port="8000" icon="cpu" server={health?.servers.qwen} also={picturesNote(health?.servers.qwen)} />
      <ServerRow name={health?.servers.image.model || 'Image model'} port="8001" icon="image" server={health?.servers.image} />
      <ServerRow name={health?.servers.voice.model || 'Transcribe 2'} port="8002" icon="mic" server={health?.servers.voice} />
      <StatusRow name="Kokoro" icon="speaker" {...speechRow(health?.servers.voice)} />
    </div>{healthError && <p className="connection-notice" role="status">
      <Icon name="alert" />Backend unreachable</p>}<div className="connection-row">
      <h3>Agent connection</h3>
      <span className={`status-badge ${connection === 'open' ? 'positive' : connection === 'closed' ? 'negative' : 'neutral'}`}>
        <span className="status-dot" />{connection === 'open' ? 'Live' : connection === 'closed' ? 'Offline' : 'Connecting'}</span>
    </div>
    <section className="turn-statistics">
      <h3>Last completed turn</h3>
      <dl>
        <div>
          <dt>Duration</dt>
          <dd>{lastDone ? duration(lastDone.ms) : '—'}</dd>
        </div>
        <div>
          <dt>Tokens</dt>
          <dd>{lastDone ? lastDone.tokens.toLocaleString() : '—'}</dd>
        </div>
        <div>
          <dt>Tool rounds</dt>
          <dd>{lastDone ? lastDone.steps : '—'}</dd>
        </div>
      </dl>
    </section>
    <p className="panel-footnote">Health checks every 5 seconds</p>
  </div>
}

/** `also` is added to the note under the name: for the chat model, whether it takes pictures. */
function ServerRow({ name, port, icon, server, also = '' }: { name: string; port: string; icon: IconName; server?: ServerStatus; also?: string }) {
  const label = !server ? 'Unknown' : !server.up ? 'Offline' : server.detail === 'busy' ? 'Busy' : 'Online'
  const tone = !server ? 'neutral' : !server.up ? 'negative' : server.detail === 'busy' ? 'working' : 'positive'
  return <StatusRow name={name} icon={icon} note={`:${port}${server?.ms != null ? ` · ${server.ms} ms` : ''}${also}`} label={label} tone={tone} title={server?.detail ?? 'Checking status…'} />
}

/** One line of "Local services": what it is, a note under its name, and its state. */
function StatusRow({ name, icon, note, label, tone, title }: { name: string; icon: IconName; note: string; label: string; tone: string; title: string }) {
  return <div className="server-row" title={title}>
    <Icon name={icon} />
    <div className="server-description">
      <strong>{name}</strong>
      <span>{note}</span>
    </div>
    <span className={`status-badge ${tone}`}>
      <span className="status-dot" />{label}</span>
  </div>
}
