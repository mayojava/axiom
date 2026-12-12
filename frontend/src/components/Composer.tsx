import { useEffect, useRef } from 'react'

type Props = {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  disabled: boolean
  busy: boolean
}

const TOOLS = ['web', 'files', 'scores', 'image']

export function Composer({ value, onChange, onSend, disabled, busy }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)

  // Grow with the text, up to about 8 lines.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [value])

  // When "Edit" on an image fills the box, put the cursor at the end.
  useEffect(() => {
    if (value.endsWith(': ')) ref.current?.focus()
  }, [value])

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSend()
      }}
      className="max-w-3xl mx-auto rounded-2xl border border-edge transition-shadow focus-within:ring-glow well"
    >
      <label htmlFor="prompt" className="sr-only">
        Message Axiom
      </label>
      <textarea
        id="prompt"
        ref={ref}
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            onSend()
          }
        }}
        placeholder={disabled ? 'Connecting to the agent…' : 'Give Axiom a task. Enter to send, Shift+Enter for a new line'}
        className="w-full resize-none bg-transparent px-4 pt-3 text-[15px] placeholder:text-dim outline-none"
      />
      <div className="flex items-center gap-2 px-3 pb-3">
        <div className="hidden sm:flex items-center gap-1.5">
          {TOOLS.map((t) => (
            <span key={t} className="rounded-md border border-edge px-2 py-1 font-mono text-[10.5px] text-ion">
              ◉ {t}
            </span>
          ))}
        </div>
        <div className="flex-1" />
        <span className="hud-label hidden sm:inline">voice · soon</span>
        <button type="button" disabled className="rounded-full cursor-not-allowed" aria-label="Voice input (coming soon)" title="Voice input is coming in a later step">
          <span className="orb off block" />
        </button>
        <button
          type="submit"
          disabled={disabled || busy || !value.trim()}
          className="rounded-xl px-4 py-2 text-sm font-medium text-void disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ background: 'linear-gradient(135deg, #B6F6FF, var(--ion))', boxShadow: '0 0 18px rgba(98,230,255,.35)' }}
        >
          {busy ? 'Working…' : 'Send'}
        </button>
      </div>
    </form>
  )
}
