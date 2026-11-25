import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatResult, formatStep, parseResult, parseStep, percentile, selectionVerdict, summarize, type MeasureResult } from '../src/measure-log.ts'

const r = (selBefore: number | null, selAfter: number | null): MeasureResult => ({ method: 'upgrade', ms: [1], selBefore, selAfter })

test('result and step lines round-trip', () => {
  const res: MeasureResult = { method: 'rebuild', ms: [1.5, 2], selBefore: 1, selAfter: 0 }
  assert.deepEqual(parseResult(formatResult(res)), res)
  assert.deepEqual(parseStep(formatStep({ method: 'upgrade', step: 'down' })), { method: 'upgrade', step: 'down' })
})

test('parsers reject other lines and bad shapes', () => {
  assert.equal(parseResult('MEASURE done'), null)
  assert.equal(parseResult('HARNESS spec=a'), null)
  assert.equal(parseResult('MEASURE {oops'), null)
  assert.equal(parseResult('MEASURE {"method":"x","ms":[],"selBefore":0,"selAfter":0}'), null)
  assert.equal(parseResult('MEASURE {"method":"upgrade","ms":["a"],"selBefore":0,"selAfter":0}'), null)
  assert.equal(parseResult('MEASURE_STEP {"method":"upgrade","step":"down"}'), null)
  assert.equal(parseStep('MEASURE_STEP {"method":"upgrade","step":"nope"}'), null)
})

test('percentile uses nearest rank and does not reorder its input', () => {
  const v = [5, 1, 4, 2, 3, 10, 9, 8, 7, 6]
  assert.equal(percentile(v, 50), 5)
  assert.equal(percentile(v, 90), 9)
  assert.equal(percentile(v, 100), 10)
  assert.equal(percentile(v, 0), 1)
  assert.deepEqual(v, [5, 1, 4, 2, 3, 10, 9, 8, 7, 6])
  assert.throws(() => percentile([], 50))
})

test('summarize gives median, p90 and max', () => {
  assert.deepEqual(summarize([3, 1, 2]), { n: 3, median: 2, p90: 3, max: 3 })
})

test('selectionVerdict', () => {
  assert.match(selectionVerdict(r(1, 1)), /^kept/)
  assert.match(selectionVerdict(r(1, 0)), /^reset/)
  assert.match(selectionVerdict(r(0, 0)), /^not testable/)
  assert.match(selectionVerdict(r(1, null)), /^unknown/)
})
