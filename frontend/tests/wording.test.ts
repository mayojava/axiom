import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listeningDetail, listeningPlaceholder, voiceHint, voiceLabel } from '../src/lib/voice/wording'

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
