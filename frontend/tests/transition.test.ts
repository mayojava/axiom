import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { moveWith, PATIENCE } from '../src/lib/core/transition'
import type { TransitionDocument } from '../src/lib/core/transition'

// moveWith gives the browser a limited time to run the update, so the clock here is the tests'.
beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }))
afterEach(() => mock.timers.reset())

/** Counts how often the update ran. */
function counter() {
  const count = { runs: 0 }
  return { count, update: () => void count.runs++ }
}

test('runs the update directly when the browser has no transitions', () => {
  const { count, update } = counter()
  moveWith({}, false, update)
  assert.equal(count.runs, 1)
})

test('runs the update directly when motion is reduced', () => {
  const { count, update } = counter()
  let asked = 0
  moveWith({ startViewTransition: () => void asked++ }, true, update)
  assert.deepEqual([count.runs, asked], [1, 0])
})

test('hands the update to the browser when it can', () => {
  const { count, update } = counter()
  let held: (() => void) | undefined
  moveWith({ startViewTransition: (callback) => void (held = callback) }, false, update)
  assert.equal(count.runs, 0, 'the update ran before the browser asked for it')
  held?.()
  assert.equal(count.runs, 1)
})

test('calls the browser’s method on the document itself', () => {
  // A real document throws "Illegal invocation" if the method is called detached.
  let receiver: unknown
  const doc: TransitionDocument = {
    startViewTransition(callback) {
      receiver = this
      callback()
    },
  }
  moveWith(doc, false, () => {})
  assert.equal(receiver, doc)
})

test('still sends when the transition call throws', () => {
  const { count, update } = counter()
  moveWith(
    {
      startViewTransition: () => {
        throw new Error('transitions are switched off')
      },
    },
    false,
    update,
  )
  assert.equal(count.runs, 1)
})

test('never runs the update twice', () => {
  const { count, update } = counter()
  let held: (() => void) | undefined
  moveWith(
    {
      startViewTransition: (callback) => {
        held = callback
        callback()
        throw new Error('failed after starting')
      },
    },
    false,
    update,
  )
  held?.()
  assert.equal(count.runs, 1)
})

/** A promise-like that writes down whether anyone asked to handle its rejection. */
function watched(name: string, handled: string[]) {
  return { catch: () => void handled.push(name) }
}

test('a transition the browser skips is not reported as an error', () => {
  // A skipped transition rejects `ready`; left unhandled, that is an error in the console.
  const handled: string[] = []
  moveWith({ startViewTransition: () => ({ ready: watched('ready', handled) }) }, false, () => {})
  assert.deepEqual(handled, ['ready'])
})

test('an update that fails inside a transition is still reported', () => {
  // The browser reports a failed update through `updateCallbackDone`, so that one must stay unhandled.
  const handled: string[] = []
  const transition = { ready: watched('ready', handled), finished: watched('finished', handled), updateCallbackDone: watched('updateCallbackDone', handled) }
  moveWith({ startViewTransition: () => transition }, false, () => {})
  assert.ok(!handled.includes('updateCallbackDone'), 'a failing update would be swallowed')
})

test('copes with a browser that returns nothing from the call', () => {
  const { count, update } = counter()
  moveWith({ startViewTransition: (callback) => void callback() }, false, update)
  moveWith({ startViewTransition: (callback) => (callback(), null) }, false, update)
  assert.equal(count.runs, 2)
})

test('an update that fails still surfaces its error', () => {
  const broken = () => {
    throw new Error('send failed')
  }
  assert.throws(() => moveWith({}, false, broken), /send failed/)
  assert.throws(() => moveWith({ startViewTransition: (callback) => callback() }, false, broken), /send failed/)
})

// ---------- a browser that is not drawing frames ----------

test('does not hold the update back for a browser that never asks for it', () => {
  const { count, update } = counter()
  moveWith({ startViewTransition: () => ({}) }, false, update)
  mock.timers.tick(PATIENCE - 1)
  assert.equal(count.runs, 0, 'gave up on the browser too early')
  mock.timers.tick(1)
  assert.equal(count.runs, 1)
})

test('a browser that asks late finds the update already done', () => {
  const { count, update } = counter()
  let held: (() => void) | undefined
  moveWith({ startViewTransition: (callback) => void (held = callback) }, false, update)
  mock.timers.tick(PATIENCE)
  held?.()
  assert.equal(count.runs, 1)
})

test('once the browser has run the update, waiting changes nothing', () => {
  const { count, update } = counter()
  moveWith({ startViewTransition: (callback) => void callback() }, false, update)
  mock.timers.tick(PATIENCE * 2)
  assert.equal(count.runs, 1)
})

test('nothing is left waiting when no transition was started', () => {
  const { count, update } = counter()
  moveWith({}, false, update)
  moveWith({ startViewTransition: () => {} }, true, update)
  mock.timers.tick(PATIENCE * 2)
  assert.equal(count.runs, 2)
})
