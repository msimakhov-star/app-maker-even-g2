// Which recordings are worth sending to speech to text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { missText } from '../src/host/hear.ts'
import { Recording, SAMPLE_RATE, verdict } from '../src/voice.ts'

function chunk(amplitude: number, ms: number): Uint8Array {
  const n = Math.round((SAMPLE_RATE * ms) / 1000)
  const view = new DataView(new ArrayBuffer(n * 2))
  for (let i = 0; i < n; i++) view.setInt16(i * 2, amplitude, true)
  return new Uint8Array(view.buffer)
}
const recorded = (amplitude: number, ms: number) => {
  const rec = new Recording(() => 0)
  rec.add(chunk(amplitude, ms))
  return rec
}

test('a cancelled recording is cancelled, whatever it holds', () => {
  assert.equal(verdict(recorded(2000, 1000), 'cancel', false), 'cancelled')
})

test('no audio at all is silent', () => {
  assert.equal(verdict(new Recording(() => 0), 'tap', false), 'silent')
})

test('under half a second is short', () => {
  assert.equal(verdict(recorded(2000, 200), 'tap', false), 'short')
})

test('long enough but never loud is silent, unless silence is accepted', () => {
  assert.equal(verdict(recorded(50, 1000), 'tap', false), 'silent')
  assert.equal(verdict(recorded(50, 1000), 'tap', true), null)
})

test('speech of enough length is usable', () => {
  assert.equal(verdict(recorded(2000, 1000), 'tap', false), null)
})

test('with silence accepted, no audio is still silent and a short clip is still short', () => {
  assert.equal(verdict(new Recording(() => 0), 'tap', true), 'silent')
  assert.equal(verdict(recorded(50, 200), 'tap', true), 'short')
})

test('miss text names the gesture of the flow that recorded (#126)', () => {
  assert.equal(missText('silent', true), "Didn't hear anything. Hold, speak, then release.")
  assert.equal(missText('silent', false), "Didn't hear anything. Tap, speak, then tap.")
  assert.equal(missText('short', true), 'Too short. Hold while you speak.')
  assert.equal(missText('short', false), 'Too short. Speak, then tap.')
  assert.equal(missText('cancelled', false), 'Cancelled.')
})
