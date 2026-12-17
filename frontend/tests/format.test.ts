import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clock } from '../src/lib/format'

test('clock shows minutes and zero-padded seconds', () => {
  assert.equal(clock(0), '0:00')
  assert.equal(clock(7), '0:07')
  assert.equal(clock(75), '1:15')
  assert.equal(clock(600), '10:00')
})

test('clock never shows a negative or broken time', () => {
  assert.equal(clock(-3), '0:00')
  assert.equal(clock(7.9), '0:07')
  assert.equal(clock(Number.NaN), '0:00')
})
