import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coreDetail } from '../src/lib/core/detail'

const sizes = Array.from({ length: 400 - 16 + 1 }, (_, index) => index + 16)

test('38px is the small tier, 72px medium, 300px large', () => {
  assert.deepEqual([32, 38, 56, 72, 140, 300].map((size) => coreDetail(size).tier), ['small', 'small', 'medium', 'medium', 'large', 'large'])
})

test('the small tier draws no dots, ticks or orbit', () => {
  const { dot, ticks, orbit } = coreDetail(38)
  assert.deepEqual([dot, ticks, orbit], [0, 0, false])
})

test('the small tier draws a fraction of the large tier', () => {
  const small = coreDetail(38)
  const large = coreDetail(300)
  assert.ok(small.rows * small.segments <= 150, 'the small grid is too dense to read as a globe')
  assert.ok(small.rows * small.segments < (large.rows * large.segments) / 4)
})

test('the large tier keeps the 21 by 48 grid', () => {
  const { rows, segments, meridianEvery } = coreDetail(300)
  assert.deepEqual([rows, segments, meridianEvery], [21, 48, 3])
})

test('lines are never thinner than 0.6px', () => {
  for (const size of sizes) assert.ok(coreDetail(size).line >= 0.6, `line is ${coreDetail(size).line}px at ${size}px`)
})

test('lines get heavier as the core gets larger', () => {
  assert.ok(coreDetail(320).line > coreDetail(140).line)
})

test('the sphere always fits its box', () => {
  for (const size of sizes) assert.ok(coreDetail(size).radius * 2 <= size, `the sphere overflows at ${size}px`)
})

test('meridians and dots land on grid points', () => {
  for (const size of [38, 72, 300]) {
    const { segments, meridianEvery, dotEvery } = coreDetail(size)
    assert.equal(segments % meridianEvery, 0)
    assert.equal(segments % dotEvery, 0)
  }
})

test('larger cores redraw at least as often', () => {
  assert.ok(coreDetail(300).interval <= coreDetail(72).interval)
  assert.ok(coreDetail(72).interval <= coreDetail(38).interval)
})

test('a size that is zero, negative or not a number is safe', () => {
  for (const size of [0, -20, Number.NaN]) {
    const detail = coreDetail(size)
    assert.equal(detail.radius, 0)
    assert.ok(Object.values(detail).every((value) => typeof value !== 'number' || Number.isFinite(value)))
  }
})
