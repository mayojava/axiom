import { useCallback, useEffect, useRef, useState } from 'react'
import { api, chatSocketUrl } from '../lib/api'
import type { AgentEvent, ServerMessage, Turn } from '../lib/types'

export type Connection = 'connecting' | 'open' | 'closed'

/**
 * Owns the chat WebSocket and the current conversation.
 * - send(text): starts a turn; events stream into the last turn as they arrive
 * - openSession(id) / newSession(): switch conversations
 * - onTurnEnd: called after "done" or "error" so the app can refresh files, sessions, health
 */
export function useAgent(onTurnEnd: () => void) {
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [title, setTitle] = useState('New session')
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [connection, setConnection] = useState<Connection>('connecting')

  const wsRef = useRef<WebSocket | null>(null)
  const onTurnEndRef = useRef(onTurnEnd)
  onTurnEndRef.current = onTurnEnd

  useEffect(() => {
    let stopped = false
    let retries = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const addEvent = (ev: AgentEvent) =>
      setTurns((prev) => {
        if (prev.length === 0) return prev
        const last = prev[prev.length - 1]
        return [...prev.slice(0, -1), { ...last, events: [...last.events, ev] }]
      })

    const handle = (msg: ServerMessage) => {
      if (msg.type === 'session') {
        setSessionId(msg.id)
        setTitle(msg.title)
        return
      }
      addEvent(msg)
      if (msg.type === 'done' || msg.type === 'error') {
        setBusy(false)
        onTurnEndRef.current()
      }
    }

    const connect = () => {
      setConnection('connecting')
      const ws = new WebSocket(chatSocketUrl())
      wsRef.current = ws
      ws.onopen = () => {
        retries = 0
        setConnection('open')
      }
      ws.onmessage = (e) => handle(JSON.parse(e.data) as ServerMessage)
      ws.onclose = () => {
        setConnection('closed')
        setBusy(false)
        if (!stopped) {
          // back off: 1s, 2s, 4s ... up to 10s, so a stopped backend isn't hammered
          timer = setTimeout(connect, Math.min(1000 * 2 ** retries++, 10000))
        }
      }
    }

    connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      wsRef.current?.close()
    }
  }, [])

  const send = useCallback(
    (text: string) => {
      const ws = wsRef.current
      const clean = text.trim()
      if (!clean || busy || !ws || ws.readyState !== WebSocket.OPEN) return false
      setTurns((prev) => [...prev, { user: clean, events: [], started: Date.now() / 1000 }])
      setBusy(true)
      ws.send(JSON.stringify({ type: 'message', text: clean, session_id: sessionId }))
      return true
    },
    [busy, sessionId],
  )

  const newSession = useCallback(() => {
    if (busy) return
    setSessionId(null)
    setTitle('New session')
    setTurns([])
  }, [busy])

  const openSession = useCallback(
    async (id: string) => {
      if (busy) return
      const s = await api.session(id)
      setSessionId(s.id)
      setTitle(s.title)
      setTurns(s.turns)
    },
    [busy],
  )

  /** Answer an approval request (Run = true, Deny = false). */
  const respond = useCallback((id: string, approved: boolean) => {
    wsRef.current?.send(JSON.stringify({ type: 'approval', id, approved }))
  }, [])

  return { sessionId, title, turns, busy, connection, send, newSession, openSession, respond }
}
