import type { Health, SessionDetail, SessionSummary, WorkspaceFile } from './types'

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
}

/** URL for showing a workspace file (e.g. an <img src>). */
export const fileUrl = (name: string) => `${API}/files/${name.split('/').map(encodeURIComponent).join('/')}`

/** ws:// or wss:// URL for the chat socket, on the same host as the page. */
export const chatSocketUrl = () => {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${API}/ws/chat`
}
