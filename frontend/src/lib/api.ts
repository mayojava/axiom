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
  /**
   * Saves a picture in the workspace, through the backend. Returns its name there.
   * It gives up after `limitMs`: while a message's pictures upload, the message box and the
   * conversation are held, and an upload that is never answered would hold them for good.
   */
  upload: async (picture: File, limitMs = uploadLimit(picture.size)): Promise<string> => {
    const form = new FormData()
    form.append('file', picture, picture.name)
    const request = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('The picture couldn’t be uploaded: the backend took too long to answer.'))
        request.abort() // the request is dropped, not left running behind the page
      }, limitMs)
    })
    const saved = async () => {
      // A fetch that never reaches the backend fails with the browser's own words ("Failed to fetch").
      const res = await fetch(`${API}/uploads`, { method: 'POST', body: form, signal: request.signal }).catch(() => {
        throw new Error('The picture couldn’t be uploaded: the backend can’t be reached.')
      })
      if (!res.ok) throw new Error(await reason(res, `The picture couldn’t be uploaded (HTTP ${res.status}).`))
      return ((await res.json()) as { file: string }).file
    }
    try {
      return await Promise.race([saved(), tooLong])
    } finally {
      clearTimeout(timer)
    }
  },
  forget: async (id: string) => {
    const res = await fetch(`${API}/memory/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`/memory/${id} → HTTP ${res.status}`)
  },
}

/**
 * How long one picture may take to reach the workspace, in milliseconds: half a minute, and a
 * second more for every 64 KB. That is slower than any link Axiom is used over, so a real upload
 * is never cut off, and a small picture does not hold the page for minutes when the backend is stuck.
 */
export const uploadLimit = (bytes: number) => 30_000 + Math.ceil(bytes / (64 * 1024)) * 1000

/**
 * The message that starts a turn on the chat socket. `spoken` asks for an answer that opens with
 * sentences to read aloud; a typed message is sent without it, exactly as it always was.
 * `pictures` are the names api.upload gave; a message without any says nothing of pictures.
 */
export function chatMessage(text: string, sessionId: string | null, spoken: boolean, pictures: string[] = []) {
  const message = { type: 'message' as const, text: text.trim(), session_id: sessionId }
  const marked = spoken ? { ...message, spoken: true as const } : message
  return pictures.length > 0 ? { ...marked, pictures } : marked
}

/** URL for showing a workspace file (e.g. an <img src>). */
export const fileUrl = (name: string) => `${API}/files/${name.split('/').map(encodeURIComponent).join('/')}`

/** ws:// or wss:// URL for the chat socket, on the same host as the page. */
export const chatSocketUrl = () => {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${API}/ws/chat`
}
