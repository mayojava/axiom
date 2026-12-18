import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PING_LIFE, createSignal, energyOf, kick, look, settle, strike } from '../src/lib/core/signal'

const near = (actual: number, expected: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)
const rest = { level: 0, impulse: 0 }

test('a new signal is at rest', () => {
  assert.deepEqual(createSignal(), { level: 0, impulse: 0, lookX: 0, lookY: 0, pings: [] })
})

test('each signal is its own object', () => {
  const first = createSignal()
  strike(first, 0.5, 1)
  assert.deepEqual(createSignal().pings, [])
})

// ---------- impulse ----------

test('a kick adds to the impulse and stops at one', () => {
  const signal = createSignal()
  kick(signal, 0.4)
  near(signal.impulse, 0.4)
  kick(signal, 0.9)
  assert.equal(signal.impulse, 1)
})

test('a kick that is not a positive number changes nothing', () => {
  const signal = createSignal()
  kick(signal, 0.3)
  kick(signal, -1)
  kick(signal, 0)
  kick(signal, Number.NaN)
  near(signal.impulse, 0.3)
})

test('the impulse halves every 0.4 seconds', () => {
  const signal = createSignal()
  kick(signal, 1)
  settle(signal, 0.4, 0)
  near(signal.impulse, 0.5)
  settle(signal, 0.8, 0)
  near(signal.impulse, 0.125)
})

test('a backwards or zero time step changes nothing', () => {
  const signal = createSignal()
  kick(signal, 0.8)
  settle(signal, 0, 0)
  settle(signal, -5, 0)
  settle(signal, Number.NaN, 0)
  near(signal.impulse, 0.8)
})

test('a spent impulse comes to rest at exactly zero', () => {
  const signal = createSignal()
  kick(signal, 1)
  settle(signal, 30, 0)
  assert.equal(signal.impulse, 0)
})

// ---------- pings ----------

test('a strike kicks the core and leaves a ping', () => {
  const signal = createSignal()
  strike(signal, 0.6, 10)
  near(signal.impulse, 0.6)
  assert.deepEqual(signal.pings, [10])
})

test('only the newest four pings are kept', () => {
  const signal = createSignal()
  for (let time = 1; time <= 6; time++) strike(signal, 0.1, time)
  assert.deepEqual(signal.pings, [3, 4, 5, 6])
})

test('a strike with no force leaves no ping', () => {
  const signal = createSignal()
  strike(signal, 0, 5)
  assert.deepEqual(signal.pings, [])
})

test('a ping is dropped once it is older than its life', () => {
  const signal = createSignal()
  strike(signal, 0.5, 10)
  strike(signal, 0.5, 11)
  settle(signal, 0.016, 11.5)
  assert.deepEqual(signal.pings, [11])
  settle(signal, 0.016, 11 + PING_LIFE + 0.01)
  assert.deepEqual(signal.pings, [])
})

// ---------- pointer ----------

test('the pointer is clamped to the unit square', () => {
  const signal = createSignal()
  look(signal, 2, -3)
  assert.deepEqual([signal.lookX, signal.lookY], [1, -1])
})

test('a pointer position that is not a number counts as the centre', () => {
  const signal = createSignal()
  look(signal, Number.NaN, 0.5)
  assert.deepEqual([signal.lookX, signal.lookY], [0, 0.5])
})

// ---------- energy ----------

test('an idle core at rest still breathes a little', () => {
  near(energyOf('idle', rest), 0.12)
})

test('working is livelier than thinking, and thinking than idle', () => {
  assert.ok(energyOf('working', rest) > energyOf('thinking', rest))
  assert.ok(energyOf('thinking', rest) > energyOf('idle', rest))
})

test('a voice raises the energy while listening', () => {
  assert.ok(energyOf('listening', { level: 0.8, impulse: 0 }) > energyOf('listening', rest) + 0.3)
})

test('Axiom’s own voice raises the energy while speaking', () => {
  assert.ok(energyOf('speaking', { level: 0.8, impulse: 0 }) > energyOf('speaking', rest) + 0.3)
  assert.ok(energyOf('speaking', rest) > energyOf('idle', rest), 'speaking is livelier than waiting for you')
})

test('an impulse raises the energy', () => {
  assert.ok(energyOf('idle', { level: 0, impulse: 1 }) > energyOf('idle', rest) + 0.3)
})

test('an offline core has no energy whatever it hears', () => {
  assert.equal(energyOf('offline', { level: 1, impulse: 1 }), 0)
})

test('energy never passes one', () => {
  assert.equal(energyOf('working', { level: 1, impulse: 1 }), 1)
})

test('a broken level reading does not break the energy', () => {
  near(energyOf('idle', { level: Number.NaN, impulse: 0 }), 0.12)
})
