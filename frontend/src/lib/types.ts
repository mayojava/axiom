// The event contract with the backend (backend/app/agent/events.py).
// If you add an event there, add it here too — TypeScript will then point
// at every place in the UI that needs to handle it.

export type ToolCallEvent = { type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
export type ToolResultEvent = { type: 'tool_result'; id: string; ok: boolean; preview: string; ms: number }
export type ImageEvent = { type: 'image'; file: string }
export type AnswerEvent = { type: 'answer'; text: string }
export type ErrorEvent = { type: 'error'; message: string }
export type DoneEvent = { type: 'done'; steps: number; ms: number; tokens: number }

export type ApprovalRequestEvent = { type: 'approval_request'; id: string; name: string; args: Record<string, unknown> }
export type ApprovalResultEvent = { type: 'approval_result'; id: string; approved: boolean }

export type AgentEvent =
  | ToolCallEvent
  | ToolResultEvent
  | ImageEvent
  | AnswerEvent
  | ErrorEvent
  | DoneEvent
  | ApprovalRequestEvent
  | ApprovalResultEvent

// Sent once at the start of each turn, before the agent events.
export type SessionEvent = { type: 'session'; id: string; title: string }

export type ServerMessage = AgentEvent | SessionEvent

export type Turn = {
  user: string
  /** The pictures attached to the message, by their names in the workspace. Absent when there are none. */
  pictures?: string[]
  events: AgentEvent[]
  started?: number
}

export type SessionSummary = { id: string; title: string; updated: number; turns: number }
export type SessionDetail = { id: string; title: string; updated: number; turns: Turn[] }

// model: the name a model server reports for what it's running (image and voice servers)
/** Whether the voice server can talk back, as its /health says. Only the voice server has one. */
export type SpeechStatus = { ready: boolean; model?: string; voice?: string; detail?: string }

/**
 * pictures: whether the chat model takes pictures, as the model server says: true, false (text
 * only), or null when it doesn't say. Only the chat model has one, and only while it is up.
 */
export type ServerStatus = { up: boolean; ms: number | null; detail: string; model?: string | null; speech?: SpeechStatus; pictures?: boolean | null }
export type Health = {
  status: 'ok' | 'degraded' | 'down'
  servers: { qwen: ServerStatus; image: ServerStatus; voice: ServerStatus }
}

export type Memory = { id: string; fact: string; created: number }

export type WorkspaceFile = { name: string; size: number; modified: number; kind: 'image' | 'file' }
