// The glasses orb: pixels from the vendored thinking-orbs engine, packed for the image container.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orbPixels, toGray4, toGray8 } from '../src/host/orb.ts'

test('a frame is the right size, in range, and not blank', () => {
  const px = orbPixels(96, 0.5)
  assert.equal(px.length, 96 * 96)
  assert.ok(px.every(v => v >= 0 && v <= 1))
  const lit = px.filter(v => v > 1 / 15).length
  assert.ok(lit > 100, `only ${lit} pixels lit`)
  assert.ok(lit < 96 * 96 / 2, 'mostly dark: light dots on the black display')
})

test('the orb moves: two instants give different frames', () => {
  const a = toGray4(orbPixels(96, 0))
  const b = toGray4(orbPixels(96, 0.3))
  assert.notDeepEqual(a, b)
})

test('Gray4 packs two pixels per byte, the left pixel in the high bits', () => {
  const px = new Float32Array([1, 0, 0, 1, 0.5])
  assert.deepEqual([...toGray4(px)], [0xf0, 0x0f, 0x80])
})

test('Gray8 is one byte per pixel and clamps', () => {
  assert.deepEqual([...toGray8(new Float32Array([0, 1, 2, -1]))], [0, 255, 255, 0])
})
