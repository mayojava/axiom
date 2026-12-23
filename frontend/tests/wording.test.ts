import assert from 'node:assert/strict'
import { test } from 'node:test'
import { END_LABEL, END_NAME, END_TITLE, REPLIES_NAME, listeningDetail, listeningPlaceholder, repliesTitle, speechFailed, voiceHint, voiceLabel } from '../src/lib/voice/wording'

test('the voice button reads Voice, then Stop with the time, then Transcribing', () => {
  assert.equal(voiceLabel('idle', 0, null), 'Voice')
  assert.equal(voiceLabel('recording', 7, null), 'Stop · 0:07')
  assert.equal(voiceLabel('processing', 7, null), 'Transcribing…')
  assert.equal(voiceLabel('transcribing', 7, null), 'Transcribing…')
})

test('the voice button counts down while a pause is about to send', () => {
  assert.equal(voiceLabel('recording', 9, 2), 'Sending in 2…')
  assert.equal(voiceLabel('recording', 10, 1), 'Sending in 1…')
})

test('a countdown never shows once the recording has stopped', () => {
  assert.equal(voiceLabel('processing', 10, 1), 'Transcribing…')
  assert.equal(voiceLabel('idle', 0, 1), 'Voice')
})

test('the hint says how a voice message gets sent', () => {
  assert.equal(voiceHint(true), 'Voice sends when you pause')
  assert.equal(voiceHint(false), 'Voice records until you click Stop')
})

test('the placeholder while recording says the same', () => {
  assert.equal(listeningPlaceholder(true), 'Listening… I’ll send when you pause.')
  assert.equal(listeningPlaceholder(false), 'Listening… click Stop when you’re done.')
})

test('the line under Listening says the same, and counts down', () => {
  assert.equal(listeningDetail(true, null), 'I’ll send when you pause.')
  assert.equal(listeningDetail(true, 2), 'Sending in 2… speak to keep going.')
  assert.equal(listeningDetail(true, 1), 'Sending in 1… speak to keep going.')
  assert.equal(listeningDetail(false, null), 'Click Stop when you’re done.')
})

// ---------- talk back ----------

test('the voice button reads Interrupt while Axiom speaks', () => {
  assert.equal(voiceLabel('idle', 0, null, true), 'Interrupt')
  assert.equal(voiceLabel('idle', 0, null, false), 'Voice')
  assert.equal(voiceLabel('recording', 7, null, true), 'Stop · 0:07')
  assert.equal(voiceLabel('transcribing', 0, null, true), 'Transcribing…')
})

test('the speaker button has one name, whatever its state', () => {
  assert.equal(REPLIES_NAME, 'Voice replies')
})

test('the speaker button says which voice answers', () => {
  assert.equal(repliesTitle(true, { kind: 'kokoro', name: 'af_heart' }), 'Axiom answers aloud when you speak, with Kokoro (af_heart). Click to turn voice replies off.')
  assert.equal(
    repliesTitle(true, { kind: 'system', name: 'Samantha', voiceURI: 'uri', reason: 'Loading Kokoro…' }),
    'Axiom answers aloud when you speak, with this Mac’s own voice (Samantha). Kokoro isn’t available: Loading Kokoro… Click to turn voice replies off.',
  )
})

test('the speaker button says why there is no voice', () => {
  assert.equal(
    repliesTitle(true, { kind: 'none', reason: 'The voice server is offline.' }),
    'Voice replies are on, but there is no voice to answer with. The voice server is offline.',
  )
})

test('switched off, the speaker button says how to turn it on', () => {
  for (const choice of [{ kind: 'kokoro', name: 'af_heart' }, { kind: 'none', reason: 'The voice server is offline.' }] as const) {
    assert.equal(repliesTitle(false, choice), 'Voice replies are off. Click to hear answers to what you say.')
  }
})

test('while Axiom speaks, the hint says how to stop it', () => {
  assert.equal(voiceHint(true, true), 'Esc stops Axiom speaking')
  assert.equal(voiceHint(false, true), 'Esc stops Axiom speaking')
  assert.equal(voiceHint(true, false), voiceHint(true))
})

test('an answer that could not be said gives the reason, and says what it was that failed', () => {
  assert.equal(speechFailed('The voice server is offline.'), 'Axiom couldn’t answer aloud. The voice server is offline.')
  assert.equal(speechFailed(''), 'Axiom couldn’t answer aloud.')
})

test('the End button reads End, and says that nothing is sent and no words are lost', () => {
  assert.equal(END_NAME, 'End')
  assert.ok(END_LABEL.startsWith(END_NAME), 'what a screen reader says begins with what the button shows')
  assert.match(END_TITLE, /not sent|unsent|without sending/)
  assert.match(END_TITLE, /message box/)
})

test('in a voice conversation, the hint says that Esc ends it', () => {
  for (const state of ['idle', 'recording', 'processing', 'transcribing'] as const) {
    assert.equal(voiceHint(true, false, state, true), 'Esc ends the voice conversation', state)
  }
  assert.equal(voiceHint(true, true, 'idle', true), 'Esc ends the voice conversation', 'while Axiom speaks, too')
})

test('while a recording is being made or transcribed outside a conversation, the hint says that Esc stops it without sending', () => {
  for (const state of ['recording', 'processing', 'transcribing'] as const) {
    assert.equal(voiceHint(true, false, state), 'Esc stops without sending', state)
    assert.equal(voiceHint(false, false, state), 'Esc stops without sending', state)
  }
})

test('with voice at rest the hint is as it was', () => {
  assert.equal(voiceHint(true, false, 'idle'), 'Voice sends when you pause')
  assert.equal(voiceHint(false, false, 'idle', false), 'Voice records until you click Stop')
  assert.equal(voiceHint(true, true, 'idle', false), 'Esc stops Axiom speaking')
})
