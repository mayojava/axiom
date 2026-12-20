import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { api, chatMessage, uploadLimit } from '../src/lib/api'

// ---------- the message a turn is started with ----------

test('a typed message is sent as it always was, with no word about speech', () => {
  assert.deepEqual(chatMessage('  hello  ', 's1', false), { type: 'message', text: 'hello', session_id: 's1' })
  assert.deepEqual(Object.keys(chatMessage('hello', null, false)), ['type', 'text', 'session_id'])
})

test('a message that is to be answered aloud says so', () => {
  assert.deepEqual(chatMessage('hello', null, true), { type: 'message', text: 'hello', session_id: null, spoken: true })
})

test('a message with pictures names them, and one without says nothing of pictures', () => {
  assert.deepEqual(chatMessage('What plant is this?', 's1', false, ['uploads/garden-1a2b3c.png']), {
    type: 'message',
    text: 'What plant is this?',
    session_id: 's1',
    pictures: ['uploads/garden-1a2b3c.png'],
  })
  assert.deepEqual(chatMessage('', null, true, ['uploads/a.png', 'uploads/b.jpg']), {
    type: 'message',
    text: '',
    session_id: null,
    spoken: true,
    pictures: ['uploads/a.png', 'uploads/b.jpg'],
  })
  assert.deepEqual(Object.keys(chatMessage('hello', null, false, [])), ['type', 'text', 'session_id'])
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

// ---------- uploading a picture ----------

test('upload posts the picture to the backend and returns its name in the workspace', async () => {
  const asked = backend(() => Response.json({ file: 'uploads/garden-1a2b3c.png' }))
  const picture = new File(['pixels'], 'garden.png', { type: 'image/png' })
  assert.equal(await api.upload(picture), 'uploads/garden-1a2b3c.png')
  assert.equal(asked[0].url, '/api/uploads')
  assert.equal(asked[0].init.method, 'POST')
  const sent = (asked[0].init.body as FormData).get('file') as File
  assert.equal(sent.name, 'garden.png')
  assert.equal(await sent.text(), 'pixels')
  assert.equal(asked[0].init.headers, undefined, 'the browser writes the form’s own header, with its boundary')
})

test('upload fails with the backend’s own reason', async () => {
  backend(() => Response.json({ detail: 'That picture is larger than 20 MB.' }, { status: 413 }))
  await assert.rejects(api.upload(new File(['x'], 'big.png')), { message: 'That picture is larger than 20 MB.' })
})

test('upload fails in plain words when the reason is not a sentence', async () => {
  backend(() => new Response('<html>Bad Gateway</html>', { status: 502 }))
  await assert.rejects(api.upload(new File(['x'], 'a.png')), { message: 'The picture couldn’t be uploaded (HTTP 502).' })
  backend(() => Response.json({ detail: [{ loc: ['body', 'file'], msg: 'Field required' }] }, { status: 422 }))
  await assert.rejects(api.upload(new File(['x'], 'a.png')), { message: 'The picture couldn’t be uploaded (HTTP 422).' })
})

test('upload gives up in plain words when the backend never answers, and drops the request', async () => {
  let request: AbortSignal | null | undefined
  globalThis.fetch = ((_url: string, init: RequestInit = {}) => {
    request = init.signal
    return new Promise(() => {}) // never answered; and, unlike a browser, deaf to being dropped
  }) as typeof fetch
  // Raced against a second of this test's own, so that an upload that never gives up fails here
  // instead of holding the whole run.
  let patience: ReturnType<typeof setTimeout> | undefined
  const stillWaiting = new Promise<string>((resolve) => {
    patience = setTimeout(() => resolve('still waiting'), 1000)
  })
  const upload = api.upload(new File(['x'], 'a.png'), 20).then(() => 'saved', (error: Error) => error.message)
  const outcome = await Promise.race([upload, stillWaiting])
  clearTimeout(patience)
  assert.equal(outcome, 'The picture couldn’t be uploaded: the backend took too long to answer.')
  assert.equal(request?.aborted, true)
})

test('an upload answered in time is not cut short, and its request is not dropped afterwards', async () => {
  const asked = backend(() => Response.json({ file: 'uploads/a-1a2b3c.png' }))
  assert.equal(await api.upload(new File(['x'], 'a.png'), 20), 'uploads/a-1a2b3c.png')
  await new Promise((resolve) => setTimeout(resolve, 40)) // past the limit
  assert.equal(asked[0].init.signal?.aborted, false)
})

test('how long an upload may take grows with the picture: a slow link is not cut off, a small picture does not wait long', () => {
  assert.equal(uploadLimit(0), 30_000)
  assert.equal(uploadLimit(64 * 1024), 31_000)
  assert.equal(uploadLimit(20 * 1024 * 1024), 350_000)
})

test('upload fails in plain words when the backend cannot be reached', async () => {
  backend(() => {
    throw new TypeError('Failed to fetch')
  })
  await assert.rejects(api.upload(new File(['x'], 'a.png')), { message: 'The picture couldn’t be uploaded: the backend can’t be reached.' })
})
