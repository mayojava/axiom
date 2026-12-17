import assert from 'node:assert/strict'
import { test } from 'node:test'
import { follow, loudness } from '../src/lib/core/level'

const near = (actual: number, expected: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)

/** A block of samples whose RMS level is the given number of decibels below full scale. */
const tone = (decibels: number, length = 1024) => new Float32Array(length).fill(10 ** (decibels / 20))

// ---------- loudness ----------

test('silence has no loudness', () => {
  assert.equal(loudness(new Float32Array(512)), 0)
})

test('an empty block has no loudness', () => {
  assert.equal(loudness([]), 0)
})

test('a level of -12 dBFS is full loudness', () => {
  near(loudness(tone(-12)), 1)
})

test('a level of -32 dBFS is half loudness', () => {
  near(loudness(tone(-32)), 0.5)
})

test('anything at or below -52 dBFS counts as silence', () => {
  near(loudness(tone(-52)), 0)
  assert.equal(loudness(tone(-80)), 0)
})

test('a clipped signal is still just full loudness', () => {
  assert.equal(loudness(tone(0)), 1)
})

test('a negative swing is as loud as a positive one', () => {
  near(loudness(tone(-32).map((sample) => -sample)), 0.5)
})

test('samples that are not numbers are left out', () => {
  assert.equal(loudness([Number.NaN, Number.NaN]), 0)
  near(loudness([Number.NaN, ...tone(-32, 8)]), 0.5)
})

// ---------- following it ----------

test('the shown level rises fast', () => {
  near(follow(0, 1, 0.055), 1 - Math.exp(-1))
})

test('the shown level falls slowly', () => {
  near(follow(1, 0, 0.25), Math.exp(-1))
})

test('no time passing leaves the shown level alone', () => {
  assert.equal(follow(0.3, 1, 0), 0.3)
  assert.equal(follow(0.3, 1, -1), 0.3)
  assert.equal(follow(0.3, 1, Number.NaN), 0.3)
})

test('a long gap lands on the new level', () => {
  near(follow(0, 0.7, 60), 0.7)
})

test('the shown level never overshoots', () => {
  for (const dt of [0.001, 0.05, 0.3, 5]) {
    const shown = follow(0.2, 0.9, dt)
    assert.ok(shown >= 0.2 && shown <= 0.9, `${shown} left the range at dt ${dt}`)
  }
})
