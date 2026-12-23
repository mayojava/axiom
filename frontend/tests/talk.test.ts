import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectionEvent, decide, NO_TALK, sendWaits, TALK, voiceBusy, type Action, type Facts, type Talk, type TalkEvent } from '../src/lib/voice/talk'

// The rules of a voice conversation: what happens next after each thing that can happen.
// There is no browser here. `facts` is what the page knows at that moment.

const CALM: Facts = { recording: false, transcribing: false, speaking: false, visible: true, connected: true }
const facts = (given: Partial<Facts> = {}): Facts => ({ ...CALM, ...given })
const ON: Talk = { on: true, mic: 'clicked' }
const TONING: Talk = { on: true, mic: 'toning' }
const REOPENED: Talk = { on: true, mic: 'reopened' }
const RECORDING = facts({ recording: true })
const said = (outcome: 'finished' | 'stopped' | 'failed'): TalkEvent => ({ type: 'said', outcome })
const SPOKEN: TalkEvent = { type: 'sent', spoken: true, aloud: true }
const DICTATED: TalkEvent = { type: 'sent', spoken: true, aloud: false }
const TYPED: TalkEvent = { type: 'sent', spoken: false, aloud: false }

/** Plays events one after another, each with the facts of its moment; gives back every action taken and where it ended. */
function walk(steps: [TalkEvent, Partial<Facts>?][], from: Talk = NO_TALK) {
  let talk = from
  const actions: Action[] = []
  for (const [event, given] of steps) {
    const next = decide(talk, facts(given), event)
    talk = next.talk
    actions.push(...next.actions)
  }
  return { talk, actions }
}

test('the limit for a reopened window is eight seconds', () => {
  assert.equal(TALK.silenceMs, 8000)
})

// ---------- the voice button always means "I want to talk" ----------

test('a click on Voice opens the microphone, stopping anything Axiom was saying first', () => {
  assert.deepEqual(decide(NO_TALK, CALM, { type: 'voice' }), { talk: NO_TALK, actions: ['stop-speech', 'open-mic'] })
})

test('while recording, the click is Stop: the recording is sent, in any window', () => {
  for (const talk of [NO_TALK, ON, REOPENED]) assert.deepEqual(decide(talk, RECORDING, { type: 'voice' }), { talk, actions: ['send-recording'] })
})

test('while words are being transcribed, the click does nothing', () => {
  assert.deepEqual(decide(ON, facts({ transcribing: true }), { type: 'voice' }), { talk: ON, actions: [] })
})

test('interrupting Axiom in a conversation opens a window of your own, and the conversation goes on', () => {
  const { talk, actions } = decide(ON, facts({ speaking: true }), { type: 'voice' })
  assert.deepEqual(actions, ['stop-speech', 'open-mic'], 'the speech stops before the microphone opens')
  assert.deepEqual(talk, { on: true, mic: 'clicked' })
})

// ---------- how a conversation begins ----------

test('a conversation begins when a message you spoke is sent to be answered aloud', () => {
  assert.deepEqual(decide(NO_TALK, CALM, SPOKEN), { talk: ON, actions: ['stop-answer'] })
})

test('a spoken message being sent stops an answer, but not the line Axiom is saying about its work', () => {
  // "One moment." may be in the air when the words come back from the voice server.
  for (const talk of [NO_TALK, ON, REOPENED]) {
    const { actions } = decide(talk, facts({ speaking: true }), SPOKEN)
    assert.deepEqual(actions, ['stop-answer'])
    assert.equal(actions.includes('stop-speech'), false)
  }
})

test('every other message that is sent still stops everything Axiom is saying', () => {
  assert.deepEqual(decide(NO_TALK, CALM, TYPED).actions, ['stop-speech'])
  assert.deepEqual(decide(NO_TALK, CALM, DICTATED).actions, ['stop-speech'])
  assert.equal(decide(ON, CALM, TYPED).actions[0], 'stop-speech')
  assert.equal(decide(ON, CALM, DICTATED).actions[0], 'stop-speech')
})

test('the microphone is never opened without everything Axiom is saying being stopped first', () => {
  for (const talk of [NO_TALK, ON, TONING, REOPENED]) {
    const { actions } = decide(talk, CALM, { type: 'voice' })
    assert.deepEqual(actions, ['stop-speech', 'open-mic'])
  }
})

test('a spoken message with voice replies off, or with no voice to answer, is plain dictation', () => {
  assert.deepEqual(decide(NO_TALK, CALM, DICTATED), { talk: NO_TALK, actions: ['stop-speech'] })
})

test('a typed message begins nothing, and ends whatever Axiom was saying', () => {
  assert.deepEqual(decide(NO_TALK, facts({ speaking: true }), TYPED), { talk: NO_TALK, actions: ['stop-speech'] })
})

test('a typed message does not disturb a first recording', () => {
  assert.deepEqual(decide(NO_TALK, RECORDING, TYPED).actions, ['stop-speech'])
})

// ---------- the loop ----------

test('when Axiom has finished speaking, a rising tone plays, and only then does the microphone open', () => {
  const toned = decide(ON, CALM, said('finished'))
  assert.deepEqual(toned, { talk: TONING, actions: ['rising-tone'] })
  assert.deepEqual(decide(toned.talk, CALM, { type: 'toned' }), { talk: REOPENED, actions: ['open-mic'] })
})

test('the whole loop, twice round', () => {
  const round: [TalkEvent, Partial<Facts>?][] = [[SPOKEN], [said('finished')], [{ type: 'toned' }], [{ type: 'voice' }, { recording: true }]]
  const { talk, actions } = walk([[{ type: 'voice' }], [{ type: 'voice' }, { recording: true }], ...round, ...round])
  const round1 = ['stop-answer', 'rising-tone', 'open-mic', 'send-recording'] // sent, spoken, the tone, listening again, Stop
  assert.deepEqual(actions, ['stop-speech', 'open-mic', 'send-recording', ...round1, ...round1])
  assert.deepEqual(talk, REOPENED)
})

test('outside a conversation, Axiom finishing its answer opens nothing', () => {
  assert.deepEqual(decide(NO_TALK, CALM, said('finished')), { talk: NO_TALK, actions: [] })
  assert.deepEqual(decide(NO_TALK, CALM, { type: 'toned' }), { talk: NO_TALK, actions: [] })
})

test('speech that was stopped opens nothing: whoever stopped it decides what is next', () => {
  assert.deepEqual(decide(ON, CALM, said('stopped')), { talk: ON, actions: [] })
})

test('if you clicked Voice just as Axiom finished, your window stands and no second one opens', () => {
  assert.deepEqual(decide(ON, RECORDING, said('finished')), { talk: ON, actions: [] })
  const clicked = walk([[said('finished')], [{ type: 'voice' }], [{ type: 'toned' }, { recording: true }]], ON)
  assert.deepEqual(clicked.actions, ['rising-tone', 'stop-speech', 'open-mic'])
  assert.deepEqual(clicked.talk, { on: true, mic: 'clicked' })
})

test('the approval line, said while the turn waits for you, is not the answer: when it is replaced or stopped nothing opens', () => {
  assert.deepEqual(decide(ON, CALM, said('stopped')).actions, [])
})

// ---------- the eight ways it ends ----------

test('1. End or Esc stops everything and plays no tone', () => {
  assert.deepEqual(decide(ON, facts({ speaking: true }), { type: 'end' }), { talk: NO_TALK, actions: ['stop-speech', 'silence-answer'] })
  assert.deepEqual(decide(REOPENED, RECORDING, { type: 'end' }), { talk: NO_TALK, actions: ['stop-speech', 'close-mic', 'silence-answer'] })
  assert.deepEqual(decide(ON, facts({ transcribing: true }), { type: 'end' }), { talk: NO_TALK, actions: ['stop-speech', 'hold-words', 'silence-answer'] })
  assert.deepEqual(decide(ON, CALM, { type: 'end' }), { talk: NO_TALK, actions: ['stop-speech', 'silence-answer'] }, 'while Axiom thinks: the turn carries on and its answer is not said')
})

test('2. eight seconds without a voice in a window Axiom reopened closes it, with a falling tone', () => {
  assert.deepEqual(decide(REOPENED, RECORDING, { type: 'silence' }), { talk: NO_TALK, actions: ['close-mic', 'falling-tone'] })
})

test('3. a recording with no speech in it, or one that cannot be transcribed, ends it with a falling tone', () => {
  assert.deepEqual(decide(ON, CALM, { type: 'unheard' }), { talk: NO_TALK, actions: ['falling-tone'] })
})

test('4. a turn that fails ends it with a falling tone, and cuts off anything Axiom was saying', () => {
  assert.deepEqual(decide(ON, CALM, { type: 'failed' }), { talk: NO_TALK, actions: ['stop-speech', 'falling-tone'] })
})

test('4. a dropped connection ends it: at once while you are being listened to or Axiom is thinking', () => {
  assert.deepEqual(decide(REOPENED, RECORDING, { type: 'dropped' }), { talk: NO_TALK, actions: ['close-mic', 'falling-tone'] })
  assert.deepEqual(decide(ON, CALM, { type: 'dropped' }), { talk: NO_TALK, actions: ['falling-tone'] })
})

test('4. a connection that drops while your words are being transcribed ends it; the words go into the message box', () => {
  const { talk, actions } = walk([[{ type: 'dropped' }, { transcribing: true, connected: false }], [{ type: 'unsent' }, { connected: false }]], ON)
  assert.deepEqual(actions, ['hold-words', 'falling-tone'], 'one tone, not two')
  assert.deepEqual(talk, NO_TALK)
})

test('4. a connection lost in the middle of a turn is a failed turn; lost between turns, a dropped connection', () => {
  assert.deepEqual(connectionEvent({ open: true, busy: true }, false), { type: 'failed' })
  assert.deepEqual(connectionEvent({ open: true, busy: false }, false), { type: 'dropped' })
  assert.equal(connectionEvent({ open: true, busy: true }, true), null, 'still connected')
  assert.equal(connectionEvent({ open: false, busy: false }, false), null, 'it was already gone')
  assert.equal(connectionEvent({ open: false, busy: false }, true), null, 'coming back is no news')
})

test('4. a turn cut off while Axiom was saying it needs your OK: the line stops and the conversation ends', () => {
  assert.deepEqual(decide(ON, facts({ speaking: true, connected: false }), { type: 'failed' }), { talk: NO_TALK, actions: ['stop-speech', 'falling-tone'] })
})

test('4. a connection that drops while Axiom is speaking lets it finish; then the microphone does not reopen', () => {
  const { talk, actions } = walk([[{ type: 'dropped' }, { speaking: true, connected: false }], [said('finished'), { connected: false }]], ON)
  assert.deepEqual(actions, ['falling-tone'])
  assert.deepEqual(talk, NO_TALK)
})

test('4. a connection that is back by the time Axiom has finished costs nothing', () => {
  const { talk, actions } = walk([[{ type: 'dropped' }, { speaking: true, connected: false }], [said('finished')]], ON)
  assert.deepEqual([talk, actions], [TONING, ['rising-tone']])
})

test('4. spoken words that could not be sent end it; they are in the message box', () => {
  assert.deepEqual(decide(ON, CALM, { type: 'unsent' }), { talk: NO_TALK, actions: ['falling-tone'] })
})

test('5. a typed message ends it without a tone, and keeps what you were saying', () => {
  assert.deepEqual(decide(REOPENED, RECORDING, TYPED), { talk: NO_TALK, actions: ['stop-speech', 'close-mic'] })
  assert.deepEqual(decide(ON, facts({ transcribing: true }), TYPED), { talk: NO_TALK, actions: ['stop-speech', 'hold-words'] })
  assert.deepEqual(decide(ON, facts({ speaking: true }), TYPED), { talk: NO_TALK, actions: ['stop-speech'] })
})

test('5. another chat or a new one ends it without a tone', () => {
  assert.deepEqual(decide(ON, facts({ speaking: true }), { type: 'left' }), { talk: NO_TALK, actions: ['stop-speech', 'silence-answer'] })
  assert.deepEqual(decide(REOPENED, RECORDING, { type: 'left' }), { talk: NO_TALK, actions: ['stop-speech', 'silence-answer', 'close-mic'] })
  assert.deepEqual(decide(ON, facts({ transcribing: true }), { type: 'left' }), { talk: NO_TALK, actions: ['stop-speech', 'silence-answer', 'hold-words'] })
})

test('5. turning voice replies off in a conversation ends it the same way as End', () => {
  for (const given of [{ speaking: true }, { recording: true }, { transcribing: true }, {}]) {
    assert.deepEqual(decide(ON, facts(given), { type: 'muted' }), decide(ON, facts(given), { type: 'end' }))
  }
})

test('6. the page out of sight when the microphone would reopen ends it, with a falling tone', () => {
  assert.deepEqual(decide(ON, facts({ visible: false }), said('finished')), { talk: NO_TALK, actions: ['falling-tone'] })
  assert.deepEqual(decide(TONING, facts({ visible: false }), { type: 'toned' }), { talk: NO_TALK, actions: ['falling-tone'] })
  assert.deepEqual(decide(TONING, facts({ connected: false }), { type: 'toned' }), { talk: NO_TALK, actions: ['falling-tone'] })
})

test('an end that came by itself with the microphone open closes it, and keeps your words', () => {
  for (const event of [{ type: 'failed' }, { type: 'unheard' }, { type: 'unsent' }, said('failed'), DICTATED] as TalkEvent[]) {
    const { talk, actions } = decide(ON, facts({ recording: true, transcribing: true }), event)
    assert.deepEqual(talk, NO_TALK, event.type)
    assert.deepEqual(actions.filter((action) => action !== 'stop-speech'), ['close-mic', 'hold-words', 'falling-tone'], event.type)
  }
})

test('Axiom finishing while words of yours are still on their way opens nothing', () => {
  assert.deepEqual(decide(ON, facts({ transcribing: true }), said('finished')), { talk: ON, actions: [] })
  assert.deepEqual(decide(TONING, facts({ transcribing: true }), { type: 'toned' }), { talk: TONING, actions: [] })
})

test('6. the page going out of sight while a reopened window is open ends it and keeps your words', () => {
  assert.deepEqual(decide(REOPENED, RECORDING, { type: 'hidden' }), { talk: NO_TALK, actions: ['close-mic', 'falling-tone'] })
})

test('6. a window you opened with a click carries on out of sight, as a recording always has', () => {
  assert.deepEqual(decide(ON, RECORDING, { type: 'hidden' }), { talk: ON, actions: [] })
  assert.deepEqual(decide(NO_TALK, RECORDING, { type: 'hidden' }), { talk: NO_TALK, actions: [] })
})

test('6. switching away while Axiom speaks lets it finish; the microphone then does not reopen', () => {
  const { talk, actions } = walk([[{ type: 'hidden' }, { speaking: true, visible: false }], [said('finished'), { visible: false }]], ON)
  assert.deepEqual(actions, ['falling-tone'])
  assert.deepEqual(talk, NO_TALK)
})

test('7. an answer that could not be spoken ends it, with a falling tone', () => {
  assert.deepEqual(decide(ON, CALM, said('failed')), { talk: NO_TALK, actions: ['falling-tone'] })
})

test('7. a spoken message that goes out with no voice left to answer it ends it, with a falling tone', () => {
  assert.deepEqual(decide(ON, CALM, DICTATED), { talk: NO_TALK, actions: ['stop-speech', 'falling-tone'] })
})

test('8. a microphone the browser will not hand over ends it, with a falling tone', () => {
  assert.deepEqual(decide(REOPENED, CALM, { type: 'unheard' }), { talk: NO_TALK, actions: ['falling-tone'] })
})

test('a tone plays for every end that came by itself, and for none that you chose', () => {
  const tone = (talk: Talk, given: Partial<Facts>, event: TalkEvent) => decide(talk, facts(given), event).actions.includes('falling-tone')
  assert.equal(tone(REOPENED, { recording: true }, { type: 'silence' }), true)
  assert.equal(tone(ON, {}, { type: 'unheard' }), true)
  assert.equal(tone(ON, {}, { type: 'failed' }), true)
  assert.equal(tone(REOPENED, { recording: true }, { type: 'hidden' }), true)
  assert.equal(tone(ON, {}, said('failed')), true)
  for (const event of [{ type: 'end' }, { type: 'muted' }, { type: 'left' }, TYPED] as TalkEvent[]) {
    for (const given of [{ recording: true }, { speaking: true }, { transcribing: true }, {}]) assert.equal(tone(REOPENED, given, event), false, event.type)
  }
})

// ---------- ending never sends, and never opens anything afterwards ----------

test('no way of ending sends the recording', () => {
  const events: TalkEvent[] = [{ type: 'end' }, { type: 'muted' }, { type: 'left' }, TYPED, { type: 'silence' }, { type: 'hidden' }, { type: 'dropped' }, { type: 'failed' }, { type: 'unheard' }, { type: 'unsent' }]
  for (const event of events) assert.equal(decide(REOPENED, RECORDING, event).actions.includes('send-recording'), false, event.type)
})

test('End during the rising tone: the microphone does not open when the tone is over', () => {
  const { talk, actions } = walk([[said('finished')], [{ type: 'end' }], [{ type: 'toned' }]], ON)
  assert.deepEqual(actions, ['rising-tone', 'stop-speech', 'silence-answer'])
  assert.deepEqual(talk, NO_TALK)
})

test('after it has ended, nothing that arrives late reopens the microphone or plays a tone', () => {
  for (const event of [said('finished'), said('failed'), { type: 'toned' }, { type: 'silence' }, { type: 'hidden' }, { type: 'dropped' }, { type: 'failed' }, { type: 'unheard' }, { type: 'unsent' }] as TalkEvent[]) {
    assert.deepEqual(decide(NO_TALK, CALM, event), { talk: NO_TALK, actions: [] }, event.type)
  }
})

test('silence and going out of sight matter only in a window Axiom reopened', () => {
  for (const event of [{ type: 'silence' }, { type: 'hidden' }] as TalkEvent[]) {
    assert.deepEqual(decide(ON, RECORDING, event), { talk: ON, actions: [] }, `${event.type}, clicked window`)
    assert.deepEqual(decide(REOPENED, CALM, event), { talk: REOPENED, actions: [] }, `${event.type}, nothing recording`)
  }
})

// ---------- voice replies off, and before a conversation ----------

test('before a conversation, the switch only silences Axiom: a first recording carries on', () => {
  assert.deepEqual(decide(NO_TALK, RECORDING, { type: 'muted' }), { talk: NO_TALK, actions: ['stop-speech'] })
})

test('with no conversation, Esc still ends a recording, keeps words being transcribed, and silences Axiom', () => {
  assert.deepEqual(decide(NO_TALK, RECORDING, { type: 'end' }), { talk: NO_TALK, actions: ['stop-speech', 'close-mic', 'silence-answer'] })
  assert.deepEqual(decide(NO_TALK, facts({ transcribing: true }), { type: 'end' }), { talk: NO_TALK, actions: ['stop-speech', 'hold-words', 'silence-answer'] })
  assert.deepEqual(decide(NO_TALK, facts({ speaking: true }), { type: 'end' }), { talk: NO_TALK, actions: ['stop-speech', 'silence-answer'] })
})

test('when voice is doing nothing, End and Esc are not voice’s to handle', () => {
  assert.deepEqual(decide(NO_TALK, CALM, { type: 'end' }), { talk: NO_TALK, actions: [] })
  assert.equal(voiceBusy(NO_TALK, CALM), false)
})

test('voice is busy while it records, transcribes or speaks, and all through a conversation', () => {
  assert.equal(voiceBusy(NO_TALK, RECORDING), true)
  assert.equal(voiceBusy(NO_TALK, facts({ transcribing: true })), true)
  assert.equal(voiceBusy(NO_TALK, facts({ speaking: true })), true)
  assert.equal(voiceBusy(ON, CALM), true, 'Axiom is thinking')
})

test('leaving a chat outside a conversation silences Axiom and leaves a recording alone', () => {
  assert.deepEqual(decide(NO_TALK, RECORDING, { type: 'left' }), { talk: NO_TALK, actions: ['stop-speech', 'silence-answer'] })
})

test('the rules never change what they are given', () => {
  const talk = Object.freeze({ ...REOPENED })
  const given = Object.freeze({ ...RECORDING })
  decide(talk, given, { type: 'end' })
  assert.deepEqual(talk, REOPENED)
})

// ---------- the Send button ----------

test('Send waits for a recording you started yourself: that recording is the message', () => {
  assert.equal(sendWaits(false, 'recording'), true)
  assert.equal(sendWaits(false, 'processing'), true)
  assert.equal(sendWaits(false, 'transcribing'), true)
  assert.equal(sendWaits(false, 'idle'), false)
})

test('in a conversation Send never waits for the microphone: it opens by itself, and a typed message ends the conversation', () => {
  for (const state of ['idle', 'recording', 'processing', 'transcribing'] as const) assert.equal(sendWaits(true, state), false, state)
})
