import type { Health, Memory, SessionDetail, SessionSummary, WorkspaceFile } from './types'

// Everything goes through /api, which Vite forwards to the backend on :8080.
export const API = '/api'

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`)
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`)
  return res.json() as Promise<T>
}

export const api = {
  health: () => get<Health>('/health'),
  sessions: () => get<SessionSummary[]>('/sessions'),
  session: (id: string) => get<SessionDetail>(`/sessions/${id}`),
  files: () => get<WorkspaceFile[]>('/files'),
  memory: () => get<Memory[]>('/memory'),
  /** Send a recording to the backend, which forwards it to the voice server. */
  transcribe: async (audio: Blob): Promise<string> => {
    const form = new FormData()
    form.append('file', audio, 'voice.wav')
    const res = await fetch(`${API}/transcribe`, { method: 'POST', body: form })
    if (!res.ok) {
      let detail = `Transcription failed (HTTP ${res.status}).`
      try {
        const body = await res.json()
        if (typeof body.detail === 'string') detail = body.detail
      } catch {
        /* not JSON: keep the generic message */
      }
      throw new Error(detail)
    }
    return ((await res.json()) as { text: string }).text
  },
  forget: async (id: string) => {
    const res = await fetch(`${API}/memory/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`/memory/${id} → HTTP ${res.status}`)
  },
}

/** URL for showing a workspace file (e.g. an <img src>). */
export const fileUrl = (name: string) => `${API}/files/${name.split('/').map(encodeURIComponent).join('/')}`

/** ws:// or wss:// URL for the chat socket, on the same host as the page. */
export const chatSocketUrl = () => {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${API}/ws/chat`
}
