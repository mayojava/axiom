import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ServerStatus } from '../src/lib/types'
import { REPLIES_KEY, chooseVoice, readReplies, speechRow, writeReplies, type SystemVoice } from '../src/lib/voice/voices'

const speaking: ServerStatus = { up: true, ms: 8, detail: 'Transcribe 2', model: 'Transcribe 2', speech: { ready: true, model: 'Kokoro', voice: 'af_heart' } }
const loading: ServerStatus = { ...speaking, speech: { ready: false, detail: 'Loading Kokoro…' } }
const older: ServerStatus = { up: true, ms: 8, detail: 'Transcribe 2', model: 'Transcribe 2' }
const offline: ServerStatus = { up: false, ms: null, detail: 'ConnectError' }

const voice = (name: string, lang: string, given: Partial<SystemVoice> = {}): SystemVoice => ({ name, lang, localService: true, default: false, voiceURI: `uri:${name}`, ...given })
const samantha = voice('Samantha', 'en-US')
const daniel = voice('Daniel', 'en-GB')
const thomas = voice('Thomas', 'fr-FR')
const online = voice('Google US English', 'en-US', { localService: false })

// ---------- which voice ----------

test('Kokoro answers when the voice server says it can speak', () => {
  assert.deepEqual(chooseVoice(speaking, [samantha]), { kind: 'kokoro', name: 'af_heart' })
  assert.deepEqual(chooseVoice({ ...speaking, speech: { ready: true } }, []), { kind: 'kokoro', name: 'Kokoro' })
})

test('without Kokoro, the Mac’s own English voice answers, and the choice says why Kokoro does not', () => {
  assert.deepEqual(chooseVoice(loading, [samantha]), { kind: 'system', name: 'Samantha', voiceURI: 'uri:Samantha', reason: 'Loading Kokoro…' })
  assert.deepEqual(chooseVoice(offline, [samantha]), { kind: 'system', name: 'Samantha', voiceURI: 'uri:Samantha', reason: 'The voice server is offline.' })
  assert.equal(chooseVoice(older, [samantha]).kind, 'system')
  assert.equal(chooseVoice(undefined, [samantha]).kind, 'system')
})

test('a voice server that is down cannot speak, whatever it last said', () => {
  assert.equal(chooseVoice({ ...speaking, up: false }, [samantha]).kind, 'system')
})

test('the Mac’s default voice is used when it is English and on the Mac, else the first that is', () => {
  const pick = (voices: SystemVoice[]) => {
    const choice = chooseVoice(offline, voices)
    return choice.kind === 'system' ? choice.name : choice.kind
  }
  assert.equal(pick([samantha, { ...daniel, default: true }]), 'Daniel')
  assert.equal(pick([{ ...thomas, default: true }, samantha, daniel]), 'Samantha', 'a default that is not English does not qualify')
  assert.equal(pick([{ ...online, default: true }, daniel]), 'Daniel', 'a default that is not on the Mac does not qualify')
  assert.equal(pick([voice('Karen', 'en_AU')]), 'Karen', 'either way of writing the language counts')
  assert.equal(pick([voice('Eddy', 'EN-us')]), 'Eddy')
})

test('a voice that is not English, or not on the Mac, is never chosen', () => {
  assert.equal(chooseVoice(offline, [thomas, online, voice('Enya', 'ens-XX')]).kind, 'none')
})

test('with no voice at all, the choice says why Kokoro is not there', () => {
  const reason = (server: ServerStatus | undefined) => {
    const choice = chooseVoice(server, [])
    return choice.kind === 'none' ? choice.reason : choice.kind
  }
  assert.equal(reason(loading), 'Loading Kokoro…')
  assert.equal(reason({ ...speaking, speech: { ready: false, detail: 'Speech is switched off (SPEECH=off).' } }), 'Speech is switched off (SPEECH=off).')
  assert.equal(reason({ ...speaking, speech: { ready: false } }), 'Kokoro is not ready on the voice server.')
  assert.equal(reason(older), 'The voice server needs restarting from the updated code before it can speak.')
  assert.equal(reason(offline), 'The voice server is offline.')
  assert.equal(reason(undefined), 'The voice server can’t be checked right now.')
})

// ---------- the switch ----------

function storage(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start))
  return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) }
}
const broken = {
  getItem: () => {
    throw new Error('storage is blocked')
  },
  setItem: () => {
    throw new Error('storage is blocked')
  },
}

test('voice replies are on until they are switched off', () => {
  assert.equal(readReplies(storage()), true)
  assert.equal(readReplies(storage({ [REPLIES_KEY]: 'on' })), true)
  assert.equal(readReplies(storage({ [REPLIES_KEY]: 'off' })), false)
  assert.equal(readReplies(storage({ [REPLIES_KEY]: 'something else' })), true)
})

test('the switch is remembered', () => {
  const store = storage()
  writeReplies(store, false)
  assert.equal(store.kept.get('axiom.voiceReplies'), 'off')
  assert.equal(readReplies(store), false)
  writeReplies(store, true)
  assert.equal(store.kept.get('axiom.voiceReplies'), 'on')
  assert.equal(readReplies(store), true)
})

test('a browser without storage, or one that blocks it, still works: replies are on', () => {
  assert.equal(readReplies(undefined), true)
  assert.equal(readReplies(broken), true)
  assert.doesNotThrow(() => writeReplies(undefined, false))
  assert.doesNotThrow(() => writeReplies(broken, false))
})

// ---------- the Kokoro row in System status ----------

const upWith = (speech?: ServerStatus['speech']): ServerStatus => ({ up: true, ms: 12, detail: 'ready', model: 'Transcribe 2', ...(speech ? { speech } : {}) })

test('Kokoro ready reads Online and names its voice', () => {
  assert.deepEqual(speechRow(upWith({ ready: true, model: 'Kokoro', voice: 'af_heart' })), {
    label: 'Online',
    tone: 'positive',
    note: 'Axiom’s voice · af_heart',
    title: 'Kokoro is ready to speak with the voice af_heart.',
  })
})

test('Kokoro loading reads Loading, with the server’s own words on hover', () => {
  assert.deepEqual(speechRow(upWith({ ready: false, detail: 'Loading Kokoro…' })), { label: 'Loading', tone: 'working', note: 'Axiom’s voice', title: 'Loading Kokoro…' })
})

test('Kokoro that cannot speak reads Unavailable, with the reason on hover', () => {
  const row = speechRow(upWith({ ready: false, detail: 'Speech is switched off (SPEECH=off).' }))
  assert.deepEqual(row, { label: 'Unavailable', tone: 'neutral', note: 'Axiom’s voice', title: 'Speech is switched off (SPEECH=off).' })
  assert.equal(speechRow(upWith({ ready: false })).title, 'Kokoro is not ready on the voice server.')
})

test('a voice server from before talk back reads Unavailable, and says to restart it', () => {
  assert.deepEqual(speechRow(upWith()), {
    label: 'Unavailable',
    tone: 'neutral',
    note: 'Axiom’s voice',
    title: 'The voice server needs restarting from the updated code before it can speak.',
  })
})

test('with the voice server down, Kokoro reads Offline', () => {
  const row = speechRow({ up: false, ms: null, detail: 'connection refused', speech: { ready: true, voice: 'af_heart' } })
  assert.deepEqual(row, { label: 'Offline', tone: 'negative', note: 'Axiom’s voice', title: 'The voice server is offline.' })
})

test('before the first health check, Kokoro reads Unknown', () => {
  assert.deepEqual(speechRow(undefined), { label: 'Unknown', tone: 'neutral', note: 'Axiom’s voice', title: 'Checking status…' })
})
