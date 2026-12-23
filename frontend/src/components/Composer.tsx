import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { RecorderState } from '../hooks/useRecorder'
import { clock } from '../lib/format'
import { ATTACH_NAME, attachTitle, pastedPictures, PICTURE_TYPES, type Attachment } from '../lib/pictures'
import { sendWaits } from '../lib/voice/talk'
import type { VoiceChoice } from '../lib/voice/voices'
import { END_LABEL, END_NAME, END_TITLE, listeningPlaceholder, REPLIES_NAME, repliesTitle, voiceHint, voiceLabel } from '../lib/voice/wording'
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
  talking: boolean // a voice conversation is under way: the microphone opens again after each answer
  ending: boolean // voice is doing something that End would end; the End button shows
  onEnd: () => void // ends it, without sending
}

export type PictureProps = {
  held: Attachment[] // the pictures waiting to go with the message
  allowed: boolean // the model takes pictures, as far as the model server says
  reason: string | null // why not, when it doesn't
  problem: string | null // why a file was left out, or why the pictures could not be uploaded
  sending: boolean // the pictures are on their way to the workspace
  onAdd: (files: File[]) => void // files chosen, pasted or dropped; the app says why when it can't take them
  onRemove: (id: number) => void
}

type Props = {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  disabled: boolean
  busy: boolean
  voice: VoiceProps
  pictures: PictureProps
}
const TOOLS: { name: string; icon: IconName }[] = [{ name: 'Web', icon: 'globe' }, { name: 'Files', icon: 'folder' }, { name: 'Scores', icon: 'scores' }, { name: 'Images', icon: 'image' }]

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

export function Composer({ value, onChange, onSend, disabled, busy, voice, pictures }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const chooser = useRef<HTMLInputElement>(null)
  const [dropping, setDropping] = useState(false) // files are being dragged over the message box
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 200)}px` } }, [value])
  useEffect(() => { if (value.endsWith(': ')) ref.current?.focus() }, [value])
  // A picture that arrives puts the keyboard in the message box, ready for the words that go with
  // it. Left alone it would stay on the paperclip, where a space opens the chooser again, or be
  // nowhere at all after a drop.
  const waiting = pictures.held.length
  const waitingBefore = useRef(waiting)
  useEffect(() => {
    if (waiting > waitingBefore.current) ref.current?.focus()
    waitingBefore.current = waiting
  }, [waiting])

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
  // One sentence under the box at a time: what is wrong with a picture, or else with the voice.
  // Starting a voice message clears both, so the one that shows is never left over from before it.
  const trouble = pictures.problem ?? voice.error

  return <div className="composer-wrap">
    <form
      onSubmit={(event) => { event.preventDefault(); onSend() }}
      className={`composer ${dropping ? 'is-dropping' : ''}`}
      onDragOver={(event) => { if (carriesFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDropping(true) } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false) }}
      onDrop={(event) => { if (carriesFiles(event)) { event.preventDefault(); setDropping(false); pictures.onAdd([...event.dataTransfer.files]) } }}
    >
      {pictures.held.length > 0 && <ul className="picture-strip" aria-label="Pictures attached to this message">{pictures.held.map((picture) => <li key={picture.id}>
        <img src={picture.url} alt={picture.file.name} title={picture.file.name} />
        <button
          type="button"
          onClick={(event) => {
            // The ✕ goes away with its picture. A keyboard that was on it would be left nowhere, so it goes to the message box.
            const keyboardHere = document.activeElement === event.currentTarget
            pictures.onRemove(picture.id)
            if (keyboardHere) ref.current?.focus()
          }}
          disabled={pictures.sending}
          aria-label={`Remove ${picture.file.name}`}
          title="Remove this picture"
        >
          <Icon name="close" />
        </button>
      </li>)}</ul>}
      <label htmlFor="prompt" className="sr-only">Message Axiom</label>
      <textarea
        id="prompt"
        ref={ref}
        rows={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); onSend() } }}
        onPaste={(event) => {
          const pasted = event.clipboardData
          const found = pastedPictures([...pasted.files], pasted.getData('text/plain'), pasted.getData('text/html'))
          if (found.length === 0) return // words, or nothing Axiom takes: pasted as it always was
          event.preventDefault()
          pictures.onAdd(found)
        }}
        placeholder={disabled ? 'Connecting to the agent…' : recording ? listeningPlaceholder(voice.sendsOnPause) : 'Your next move starts here.'}
      />
      <div className="composer-controls">
        <div className="capability-list" aria-label="Available capabilities">{TOOLS.map((tool) => <span key={tool.name}>
          <Icon name={tool.icon} />{tool.name}</span>)}</div>
        <div className="composer-actions">
          {/* First in the row, so that nothing moves under the pointer when it appears. */}
          {voice.ending && <button type="button" className="end-control" onClick={voice.onEnd} aria-label={END_LABEL} title={END_TITLE}>
            <Icon name="close" />
            <span>{END_NAME}</span>
          </button>}
          {/* Off, the paperclip still takes a click, to say why: a disabled button could tell neither a keyboard nor a touch. */}
          <button
            type="button"
            className={`attach-control ${pictures.allowed ? '' : 'is-off'}`}
            onClick={() => (pictures.allowed ? chooser.current?.click() : pictures.onAdd([]))}
            disabled={pictures.sending}
            aria-disabled={!pictures.allowed}
            aria-label={ATTACH_NAME}
            title={attachTitle(pictures.reason)}
          >
            <Icon name="clip" />
          </button>
          <input ref={chooser} type="file" accept={PICTURE_TYPES.join(',')} multiple hidden onChange={(event) => {
            pictures.onAdd([...(event.target.files ?? [])])
            event.target.value = '' // so that choosing the same file again is still a change
          }} />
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
          <button type="submit" disabled={disabled || busy || sendWaits(voice.talking, voice.state) || pictures.sending || !(value.trim() || pictures.held.length > 0)} className="send-button">
            <Icon name="arrow" />
            <span>{busy ? 'Working…' : pictures.sending ? 'Uploading…' : 'Send'}</span>
          </button>
        </div>
      </div>
    </form>
    {trouble
      ? <p className="inline-error voice-error" role="alert">{trouble}</p>
      : <p className="composer-hint">Enter to send <span>·</span> Shift+Enter for a new line <span>·</span> {voiceHint(voice.sendsOnPause, voice.speaking, voice.state, voice.talking)}</p>}
  </div>
}
