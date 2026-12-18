import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sayInOrder, type Player } from '../src/lib/voice/queue'

/** A promise the test settles by hand. */
function pending<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

/** Lets everything that is ready to run, run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A player whose fetches and clips end when the test says so. Everything it is asked is written to `log`. */
function player() {
  const log: string[] = []
  const fetches = new Map<string, ReturnType<typeof pending<string>>>()
  const clips = new Map<string, ReturnType<typeof pending<void>>>()
  const stand: Player<string> = {
    fetch(text, signal) {
      log.push(`fetch ${text}`)
      const waiting = pending<string>()
      fetches.set(text, waiting)
      signal.addEventListener('abort', () => {
        log.push(`abort ${text}`)
        waiting.reject(new Error('aborted'))
      })
      return waiting.promise
    },
    play(clip, signal) {
      log.push(`play ${clip}`)
      const waiting = pending<void>()
      clips.set(clip, waiting)
      signal.addEventListener('abort', () => waiting.resolve())
      return waiting.promise
    },
  }
  return {
    log,
    stand,
    arrive: (text: string) => fetches.get(text)!.resolve(text.toUpperCase()),
    fail: (text: string, why: string) => fetches.get(text)!.reject(new Error(why)),
    end: (clip: string) => clips.get(clip)!.resolve(),
    breakClip: (clip: string, why: string) => clips.get(clip)!.reject(new Error(why)),
  }
}

test('sentences are played in order, each fetched while the one before it plays', async () => {
  const p = player()
  const done = sayInOrder(['one', 'two', 'three'], p.stand, new AbortController().signal)
  await settle()
  assert.deepEqual(p.log, ['fetch one'], 'the second is not fetched before the first has arrived')
  p.arrive('one')
  await settle()
  assert.deepEqual(p.log, ['fetch one', 'play ONE', 'fetch two'], 'the third is not fetched before the second plays')
  p.arrive('two')
  await settle()
  assert.deepEqual(p.log, ['fetch one', 'play ONE', 'fetch two'], 'the second waits for the first to end')
  p.end('ONE')
  await settle()
  assert.deepEqual(p.log, ['fetch one', 'play ONE', 'fetch two', 'play TWO', 'fetch three'])
  p.arrive('three')
  p.end('TWO')
  await settle()
  p.end('THREE')
  assert.equal(await done, 'finished')
  assert.deepEqual(p.log, ['fetch one', 'play ONE', 'fetch two', 'play TWO', 'fetch three', 'play THREE'])
})

test('with nothing to say it finishes at once and fetches nothing', async () => {
  const p = player()
  assert.equal(await sayInOrder([], p.stand, new AbortController().signal), 'finished')
  assert.deepEqual(p.log, [])
})

test('stopping while a sentence plays ends there, and gives up the fetch that was on its way', async () => {
  const p = player()
  const stop = new AbortController()
  const done = sayInOrder(['one', 'two', 'three'], p.stand, stop.signal)
  await settle()
  p.arrive('one')
  await settle()
  stop.abort()
  assert.equal(await done, 'stopped')
  assert.ok(p.log.includes('abort two'))
  assert.deepEqual(p.log.filter((line) => line.startsWith('play')), ['play ONE'])
  assert.ok(!p.log.includes('fetch three'))
})

test('stopping before the first sentence arrives plays nothing', async () => {
  const p = player()
  const stop = new AbortController()
  const done = sayInOrder(['one', 'two'], p.stand, stop.signal)
  await settle()
  stop.abort()
  assert.equal(await done, 'stopped')
  assert.deepEqual(p.log, ['fetch one', 'abort one'])
})

test('a sentence that arrives after stopping is not played', async () => {
  const p = player()
  const stop = new AbortController()
  const quiet: Player<string> = { ...p.stand, fetch: (text) => p.stand.fetch(text, new AbortController().signal) }
  const done = sayInOrder(['one'], quiet, stop.signal)
  await settle()
  stop.abort()
  p.arrive('one')
  assert.equal(await done, 'stopped')
  assert.deepEqual(p.log, ['fetch one'])
})

test('already stopped, it does nothing', async () => {
  const p = player()
  const stop = new AbortController()
  stop.abort()
  assert.equal(await sayInOrder(['one'], p.stand, stop.signal), 'stopped')
  assert.deepEqual(p.log, [])
})

test('a sentence that cannot be fetched fails the whole, and nothing later is fetched or played', async () => {
  const p = player()
  const done = sayInOrder(['one', 'two', 'three'], p.stand, new AbortController().signal)
  await settle()
  p.fail('one', 'Axiom’s voice isn’t ready: Loading Kokoro…')
  await assert.rejects(done, /Loading Kokoro…/)
  assert.deepEqual(p.log, ['fetch one'])
})

test('a sentence that cannot be played fails the whole, and nothing more is played', async () => {
  const p = player()
  const done = sayInOrder(['one', 'two', 'three'], p.stand, new AbortController().signal)
  await settle()
  p.arrive('one')
  await settle()
  p.arrive('two')
  p.breakClip('ONE', 'the browser could not play it')
  await assert.rejects(done, /could not play it/)
  assert.deepEqual(p.log, ['fetch one', 'play ONE', 'fetch two'])
})

test('a fetch that fails while a sentence plays waits for it to end, and is never an unhandled rejection', async () => {
  const unhandled: unknown[] = []
  const note = (reason: unknown) => unhandled.push(reason)
  process.on('unhandledRejection', note)
  try {
    const p = player()
    const done = sayInOrder(['one', 'two'], p.stand, new AbortController().signal)
    await settle()
    p.arrive('one')
    await settle()
    p.fail('two', 'the voice server went away')
    await settle()
    assert.deepEqual(p.log, ['fetch one', 'play ONE', 'fetch two'], 'the first sentence is still playing')
    p.end('ONE')
    await assert.rejects(done, /went away/)
    await settle()
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', note)
  }
})

test('stopping is noticed at once, even when a fetch takes no notice of the signal', async () => {
  const played: string[] = []
  const deaf: Player<string> = {
    fetch: () => new Promise<string>(() => {}), // never answers, and does not listen
    play: async (clip) => void played.push(clip),
  }
  const stop = new AbortController()
  const done = sayInOrder(['one', 'two'], deaf, stop.signal)
  await settle()
  stop.abort()
  assert.equal(await done, 'stopped')
  assert.deepEqual(played, [])
})
