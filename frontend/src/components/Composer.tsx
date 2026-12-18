import { useEffect, useRef } from 'react'
import type { RecorderState } from '../hooks/useRecorder'
import { clock } from '../lib/format'
import type { VoiceChoice } from '../lib/voice/voices'
import { listeningPlaceholder, REPLIES_NAME, repliesTitle, voiceHint, voiceLabel } from '../lib/voice/wording'
import { Icon, type IconName } from './Icon'

export type VoiceProps = {
  state: RecorderState | 'transcribing'
  seconds: number
  countdown: number | null // whole seconds before a pause sends the recording; null while nothing counts down
  sendsOnPause: boolean // a pause can be heard, so the recording sends itself; without that, only Stop sends it
  available: boolean // the voice server is up
  error: string | null
  onToggle: () => void
  speaking: boolean // Axiom is saying an answer aloud
  replies: boolean // the voice replies switch
  choice: VoiceChoice // the voice that answers, or why there is none
  onReplies: () => void // flips the switch
}

type Props = {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  disabled: boolean
  busy: boolean
  voice: VoiceProps
}
const TOOLS: { name: string; icon: IconName }[] = [{ name: 'Web', icon: 'globe' }, { name: 'Files', icon: 'folder' }, { name: 'Scores', icon: 'scores' }, { name: 'Images', icon: 'image' }]

export function Composer({ value, onChange, onSend, disabled, busy, voice }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 200)}px` } }, [value])
  useEffect(() => { if (value.endsWith(': ')) ref.current?.focus() }, [value])

  const recording = voice.state === 'recording'
  const working = voice.state === 'processing' || voice.state === 'transcribing'
  // While recording, the button must stay usable so you can always stop.
  const voiceDisabled = !recording && (working || disabled || busy || !voice.available)
  // While Axiom speaks, a click on the voice button stops it and opens the microphone.
  const interrupts = voice.speaking && voice.state === 'idle' && !voiceDisabled
  const voiceName = recording
    ? voice.countdown === null ? `Stop recording (${clock(voice.seconds)})` : `Sending in ${voice.countdown}. Stop recording and send now`
    : working ? 'Transcribing' : interrupts ? 'Interrupt Axiom and start a voice message' : 'Start voice message'
  const voiceTitle = !voice.available && !recording
    ? 'The voice server is offline. Check it’s running on the voice laptop.'
    : recording ? 'Stop recording and send' : interrupts ? 'Stop Axiom speaking and record a voice message' : 'Record a voice message'
  // The loudspeaker is crossed out whenever your next spoken message would get no spoken answer.
  const silent = !voice.replies || voice.choice.kind === 'none'

  return <div className="composer-wrap">
    <form onSubmit={(event) => { event.preventDefault(); onSend() }} className="composer">
      <label htmlFor="prompt" className="sr-only">Message Axiom</label>
      <textarea id="prompt" ref={ref} rows={1} value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); onSend() } }} placeholder={disabled ? 'Connecting to the agent…' : recording ? listeningPlaceholder(voice.sendsOnPause) : 'Your next move starts here.'} />
      <div className="composer-controls">
        <div className="capability-list" aria-label="Available capabilities">{TOOLS.map((tool) => <span key={tool.name}>
          <Icon name={tool.icon} />{tool.name}</span>)}</div>
        <div className="composer-actions">
          <button type="button" className={`replies-control ${silent ? 'is-silent' : ''}`} onClick={voice.onReplies} aria-pressed={voice.replies} aria-label={REPLIES_NAME} title={repliesTitle(voice.replies, voice.choice)}>
            <Icon name={silent ? 'speakerOff' : 'speaker'} />
          </button>
          <button
            type="button"
            className={`voice-control ${recording ? 'is-recording' : ''} ${working ? 'is-working' : ''}`}
            disabled={voiceDisabled}
            onClick={voice.onToggle}
            aria-pressed={recording}
            aria-label={voiceName}
            title={voiceTitle}
          >
            <span className={`voice-chip ${voice.available || recording ? '' : 'off'}`} aria-hidden="true"><Icon name="mic" /></span>
            <span>{voiceLabel(voice.state, voice.seconds, voice.countdown, interrupts)}{!voice.available && !recording && !working && <span className="voice-soon"> · offline</span>}</span>
          </button>
          <button type="submit" disabled={disabled || busy || recording || working || !value.trim()} className="send-button">
            <Icon name="arrow" />
            <span>{busy ? 'Working…' : 'Send'}</span>
          </button>
        </div>
      </div>
    </form>
    {voice.error
      ? <p className="inline-error voice-error" role="alert">{voice.error}</p>
      : <p className="composer-hint">Enter to send <span>·</span> Shift+Enter for a new line <span>·</span> {voiceHint(voice.sendsOnPause, voice.speaking)}</p>}
  </div>
}
