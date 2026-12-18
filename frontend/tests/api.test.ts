import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { api, chatMessage } from '../src/lib/api'

// ---------- the message a turn is started with ----------

test('a typed message is sent as it always was, with no word about speech', () => {
  assert.deepEqual(chatMessage('  hello  ', 's1', false), { type: 'message', text: 'hello', session_id: 's1' })
  assert.deepEqual(Object.keys(chatMessage('hello', null, false)), ['type', 'text', 'session_id'])
})

test('a message that is to be answered aloud says so', () => {
  assert.deepEqual(chatMessage('hello', null, true), { type: 'message', text: 'hello', session_id: null, spoken: true })
})

// ---------- asking the backend to speak ----------

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** Stands in for the backend: answers every request with `reply`, and remembers what was asked. */
function backend(reply: () => Response) {
  const asked: { url: string; init: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    asked.push({ url, init })
    return reply()
  }) as typeof fetch
  return asked
}

test('speak posts the sentence to the backend and returns the sound', async () => {
  const asked = backend(() => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { 'Content-Type': 'audio/wav' } }))
  const stop = new AbortController()
  const sound = await api.speak('It is raining.', stop.signal)
  assert.deepEqual([...new Uint8Array(sound)], [82, 73, 70, 70])
  assert.equal(asked[0].url, '/api/speak')
  assert.equal(asked[0].init.method, 'POST')
  assert.equal(asked[0].init.body, JSON.stringify({ text: 'It is raining.' }))
  assert.deepEqual(asked[0].init.headers, { 'Content-Type': 'application/json' })
  assert.equal(asked[0].init.signal, stop.signal, 'so that stopping gives the request up')
})

test('speak fails with the backend’s own reason', async () => {
  backend(() => Response.json({ detail: 'Axiom’s voice isn’t ready: Loading Kokoro…' }, { status: 503 }))
  await assert.rejects(api.speak('Hello.', new AbortController().signal), { message: 'Axiom’s voice isn’t ready: Loading Kokoro…' })
})

test('speak fails in plain words when the reason is not a sentence', async () => {
  backend(() => Response.json({ detail: [{ loc: ['body', 'text'], msg: 'Input should be a valid string' }] }, { status: 422 }))
  await assert.rejects(api.speak('Hello.', new AbortController().signal), { message: 'Axiom couldn’t speak (HTTP 422).' })
  backend(() => new Response('<html>Bad Gateway</html>', { status: 502 }))
  await assert.rejects(api.speak('Hello.', new AbortController().signal), { message: 'Axiom couldn’t speak (HTTP 502).' })
})

test('transcribe still fails with the backend’s own reason', async () => {
  backend(() => Response.json({ detail: 'Can’t reach the voice server.' }, { status: 503 }))
  await assert.rejects(api.transcribe(new Blob(['x'])), { message: 'Can’t reach the voice server.' })
  backend(() => new Response('nope', { status: 500 }))
  await assert.rejects(api.transcribe(new Blob(['x'])), { message: 'Transcription failed (HTTP 500).' })
})
