import { useCallback, useEffect, useRef, useState } from 'react'
import { api, chatMessage, chatSocketUrl } from '../lib/api'
import { openTurn } from '../lib/pictures'
import type { AgentEvent, ServerMessage, Turn } from '../lib/types'

export type Connection = 'connecting' | 'open' | 'closed'

/**
 * Owns the chat WebSocket and the current conversation.
 * - send(text, spoken, pictures): starts a turn; events stream into the last turn as they arrive.
 *   `spoken` asks for an answer that opens with sentences to read aloud; `pictures` are the
 *   names of pictures already saved in the workspace, and with them the text may be empty
 * - openSession(id) / newSession(): switch conversations
 * - onTurnEnd: called after "done" or "error" so the app can refresh files, sessions, health
 */
export function useAgent(onTurnEnd: () => void) {
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [title, setTitle] = useState('New chat')
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [connection, setConnection] = useState<Connection>('connecting')
  // Which conversation is on screen, counted from page load. It moves on when you open another
  // conversation or start a new one, and not when the server gives a new chat its id: turns are
  // keyed by it, and a turn that is rebuilt mid-flight loses the core's move to it.
  const [thread, setThread] = useState(0)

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
    (text: string, spoken = false, pictures: string[] = []) => {
      const ws = wsRef.current
      const turn = openTurn(text, pictures, Date.now() / 1000)
      if (!turn || busy || !ws || ws.readyState !== WebSocket.OPEN) return false
      setTurns((prev) => [...prev, turn])
      setBusy(true)
      ws.send(JSON.stringify(chatMessage(turn.user, sessionId, spoken, pictures)))
      return true
    },
    [busy, sessionId],
  )

  const newSession = useCallback(() => {
    if (busy) return
    setSessionId(null)
    setTitle('New chat')
    setTurns([])
    setThread((count) => count + 1)
  }, [busy])

  const openSession = useCallback(
    async (id: string) => {
      if (busy) return
      const s = await api.session(id)
      setSessionId(s.id)
      setTitle(s.title)
      setTurns(s.turns)
      setThread((count) => count + 1)
    },
    [busy],
  )

  /** Answer an approval request (Run = true, Deny = false). */
  const respond = useCallback((id: string, approved: boolean) => {
    wsRef.current?.send(JSON.stringify({ type: 'approval', id, approved }))
  }, [])

  return { sessionId, title, turns, busy, connection, thread, send, newSession, openSession, respond }
}
