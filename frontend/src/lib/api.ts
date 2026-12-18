import type { Health, Memory, SessionDetail, SessionSummary, WorkspaceFile } from './types'

// Everything goes through /api, which Vite forwards to the backend on :8080.
export const API = '/api'

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`)
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`)
  return res.json() as Promise<T>
}

/** Why the backend refused, in its own words when it gave them as a sentence; else `fallback`. */
async function reason(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body.detail === 'string' && body.detail) return body.detail
  } catch {
    /* not JSON: keep the generic message */
  }
  return fallback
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
    if (!res.ok) throw new Error(await reason(res, `Transcription failed (HTTP ${res.status}).`))
    return ((await res.json()) as { text: string }).text
  },
  /** Has the backend get one sentence spoken by Kokoro on the voice server. Returns the sound, a WAV file. */
  speak: async (text: string, signal: AbortSignal): Promise<ArrayBuffer> => {
    const res = await fetch(`${API}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal })
    if (!res.ok) throw new Error(await reason(res, `Axiom couldn’t speak (HTTP ${res.status}).`))
    return res.arrayBuffer()
  },
  forget: async (id: string) => {
    const res = await fetch(`${API}/memory/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`/memory/${id} → HTTP ${res.status}`)
  },
}

/**
 * The message that starts a turn on the chat socket. `spoken` asks for an answer that opens with
 * sentences to read aloud; a typed message is sent without it, exactly as it always was.
 */
export function chatMessage(text: string, sessionId: string | null, spoken: boolean) {
  const message = { type: 'message' as const, text: text.trim(), session_id: sessionId }
  return spoken ? { ...message, spoken: true as const } : message
}

/** URL for showing a workspace file (e.g. an <img src>). */
export const fileUrl = (name: string) => `${API}/files/${name.split('/').map(encodeURIComponent).join('/')}`

/** ws:// or wss:// URL for the chat socket, on the same host as the page. */
export const chatSocketUrl = () => {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${API}/ws/chat`
}
