// The rules of a voice conversation: after each thing that can happen, what happens next.
// No React and no browser in here, so every rule is pinned by a test (see frontend/tests/talk.test.ts).
// The hook in hooks/useTalk.ts carries the decisions out.
//
// A conversation begins when a message you spoke is sent to be answered aloud. From then on,
// when Axiom has finished saying its answer, a rising tone plays and the microphone opens again
// by itself. It ends when you end it (End, Esc, a typed message, another chat, voice replies
// off), and it ends by itself when nothing is said, when something fails, or when the page is
// out of sight as the microphone would open. A falling tone marks an end that came by itself.
//
// Ending never sends, and never loses words: a microphone that is open is closed with `close-mic`,
// which keeps a recording that has a voice in it, and words that are being transcribed are held
// for the message box with `hold-words`.

export const TALK = {
  silenceMs: 8000, // a window Axiom reopened closes after this long without a voice
}

/**
 * `on`: a conversation is under way. `mic`: who opened the microphone, or is about to.
 * 'clicked': you did; 'toning': Axiom will, once the rising tone is over; 'reopened': Axiom did.
 */
export type Talk = { on: boolean; mic: 'clicked' | 'toning' | 'reopened' }
export const NO_TALK: Talk = { on: false, mic: 'clicked' }

/** What the page knows at the moment something happens. */
export type Facts = {
  recording: boolean // the microphone is open, or the browser is being asked for it
  transcribing: boolean // a recording that was sent is being made into words
  speaking: boolean // Axiom is saying something aloud
  visible: boolean // the page can be seen
  connected: boolean // the agent can be reached
}

export type TalkEvent =
  | { type: 'voice' } // a click on the voice button
  | { type: 'end' } // End, or Esc
  | { type: 'sent'; spoken: boolean; aloud: boolean } // a message went to Axiom: typed or spoken, and whether it will be answered aloud
  | { type: 'unsent' } // spoken words could not be sent; they are in the message box
  | { type: 'unheard' } // a recording had no speech in it, could not be transcribed, or the microphone was refused
  | { type: 'said'; outcome: 'finished' | 'stopped' | 'failed' } // what became of saying the answer; 'failed' also for an approval line that could not be said
  | { type: 'toned' } // the rising tone is over
  | { type: 'failed' } // the turn failed, or the connection was lost in the middle of it
  | { type: 'dropped' } // the connection was lost between turns
  | { type: 'silence' } // a window opened with a limit has gone that long without a voice
  | { type: 'hidden' } // the page went out of sight
  | { type: 'left' } // another chat was opened, or a new one started
  | { type: 'muted' } // voice replies were switched off

export type Action =
  | 'stop-speech' // Axiom stops talking: an answer, and a line about its work
  | 'stop-answer' // Axiom stops saying an answer; a line about its work is left to finish
  | 'open-mic' // start recording; in a 'reopened' window, with the silence limit
  | 'send-recording' // Stop: the recording is sent
  | 'close-mic' // stop recording without sending; words with a voice in them are kept
  | 'hold-words' // the words being transcribed go into the message box, unsent
  | 'silence-answer' // the running turn's answer is shown and not said
  | 'rising-tone' // play it; `toned` follows when it is over
  | 'falling-tone'

export type Decision = { talk: Talk; actions: Action[] }

/**
 * The Send button waits for voice. A recording you started yourself is about to be the message,
 * so Send waits for it. In a conversation the microphone opens by itself, and what you type
 * instead must still go: sending it ends the conversation.
 */
export function sendWaits(talking: boolean, voice: 'idle' | 'recording' | 'processing' | 'transcribing'): boolean {
  return !talking && voice !== 'idle'
}

/** Voice has something going on: End and Esc are its to handle. */
export function voiceBusy(talk: Talk, facts: Facts): boolean {
  return talk.on || facts.recording || facts.transcribing || facts.speaking
}

/**
 * What a change in the connection means. Lost in the middle of a turn, the turn has failed and
 * no answer is coming; lost between turns, the connection has dropped. Anything else is no news.
 */
export function connectionEvent(was: { open: boolean; busy: boolean }, open: boolean): TalkEvent | null {
  if (!was.open || open) return null
  return { type: was.busy ? 'failed' : 'dropped' }
}

export function decide(talk: Talk, facts: Facts, event: TalkEvent): Decision {
  const same: Decision = { talk, actions: [] }
  const over = (...actions: Action[]): Decision => ({ talk: NO_TALK, actions })
  // What keeps your words when a conversation ends with the microphone open or words on their way.
  const words: Action[] = [...(facts.recording ? (['close-mic'] as const) : []), ...(facts.transcribing ? (['hold-words'] as const) : [])]
  /** The end of a conversation that nobody asked for. */
  const byItself = (...first: Action[]): Decision => (talk.on ? over(...first, ...words, 'falling-tone') : same)

  switch (event.type) {
    case 'voice':
      // The voice button always means "I want to talk": Stop while recording, the microphone otherwise.
      if (facts.recording) return { talk, actions: ['send-recording'] }
      if (facts.transcribing) return same
      return { talk: { on: talk.on, mic: 'clicked' }, actions: ['stop-speech', 'open-mic'] }

    case 'sent':
      // A message that is sent ends whatever Axiom was saying. Only a line about its work is
      // spared, and only here: "One moment." may be in the air as your words come back (lines.ts).
      if (event.spoken && event.aloud) return { talk: { on: true, mic: 'clicked' }, actions: ['stop-answer'] }
      if (!talk.on) return { talk, actions: ['stop-speech'] }
      // A typed message is your way of ending it. A spoken one that will get no spoken answer ends it by itself.
      return event.spoken ? over('stop-speech', ...words, 'falling-tone') : over('stop-speech', ...words)

    case 'unsent':
    case 'unheard':
      return byItself()

    case 'failed':
      return byItself('stop-speech')

    case 'said':
      if (!talk.on) return same
      if (event.outcome === 'failed') return over(...words, 'falling-tone')
      // Speech that was stopped opens nothing: whoever stopped it decides what is next. Nor does
      // speech that ends while you are already being listened to.
      if (event.outcome === 'stopped' || facts.recording || facts.transcribing) return same
      if (!facts.visible || !facts.connected) return over('falling-tone')
      return { talk: { on: true, mic: 'toning' }, actions: ['rising-tone'] }

    case 'toned':
      if (!talk.on || talk.mic !== 'toning' || facts.recording || facts.transcribing) return same
      if (!facts.visible || !facts.connected) return over('falling-tone')
      return { talk: { on: true, mic: 'reopened' }, actions: ['open-mic'] }

    case 'dropped':
      // While Axiom is speaking it finishes; the end of the speech then finds the connection gone, or back.
      return facts.speaking ? same : byItself()

    case 'silence':
    case 'hidden':
      // Only a window that Axiom reopened: one you opened with a click carries on, as it always has.
      return talk.on && talk.mic === 'reopened' && facts.recording ? byItself() : same

    case 'end':
      return voiceBusy(talk, facts) ? over('stop-speech', ...words, 'silence-answer') : same

    case 'muted':
      // Before a conversation has begun, the switch only silences Axiom: a first recording carries on.
      return talk.on ? over('stop-speech', ...words, 'silence-answer') : { talk, actions: ['stop-speech'] }

    case 'left':
      return over('stop-speech', 'silence-answer', ...(talk.on ? words : []))
  }
}
