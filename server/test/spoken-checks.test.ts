import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, validateSpec, type AppSpec } from '@appmaker/shared'
import { causeOf, hasText, orderLabels, runCheck, wer } from '../eval/spoken.ts'

function example(name: string): AppSpec {
  const v = validateSpec(EXAMPLES[name])
  assert.ok(v.ok, name)
  return v.spec
}

test('wer counts word edits over spoken words, ignoring case and punctuation', () => {
  assert.equal(wer('Rest timer. Ninety seconds.', 'rest timer ninety seconds'), 0)
  assert.equal(wer('one two three four', 'one too three four'), 0.25)
  assert.equal(wer('one two', ''), 1)
})

test('checks on the shipped examples', () => {
  assert.ok(runCheck('counter', { kind: 'spec', spec: example('push-ups') }))
  assert.ok(runCheck('countdown', { kind: 'spec', spec: example('rest-timer') }))
  assert.ok(runCheck('tick_list', { kind: 'spec', spec: example('shopping-list') }))
  assert.ok(runCheck('pick', { kind: 'spec', spec: example('coin-flip') }))
  assert.ok(!runCheck('counter', { kind: 'spec', spec: example('coin-flip') }))
  assert.ok(!runCheck('countdown', { kind: 'question' }))
})

test('countdown_or_closest looks at the closest of a refusal', () => {
  const t = example('rest-timer')
  assert.ok(runCheck('countdown_or_closest', { kind: 'cannot', closest: t }))
  assert.ok(!runCheck('countdown_or_closest', { kind: 'cannot' }))
  assert.ok(!runCheck('countdown_or_closest', { kind: 'question' }))
})

test('text check is case-insensitive over text containers and string state', () => {
  const s = example('push-ups')
  const first = Object.values(s.pages)[0]!.containers.find(c => c.type === 'text')
  assert.ok(first && first.type === 'text')
  assert.ok(hasText(s, first.text.slice(0, 3).toUpperCase()))
  assert.ok(!hasText(s, 'zzz-not-there'))
})

test('an unknown check is an error, not a failure', () => {
  assert.throws(() => runCheck('nope', { kind: 'spec', spec: example('push-ups') }), /Unknown check/)
})

test('cause precedence', () => {
  const base = { pass: false, sttOk: true, wer: 0, kind: 'spec', kindOk: true }
  assert.equal(causeOf({ ...base, pass: true }), undefined)
  assert.equal(causeOf({ ...base, sttOk: false, wer: 1 }), 'stt_error')
  assert.equal(causeOf({ ...base, wer: 0.3, kind: 'error', kindOk: false }), 'mishearing')
  assert.equal(causeOf({ ...base, kind: 'error', kindOk: false }), 'generation_error')
  assert.equal(causeOf({ ...base, kind: 'cannot', kindOk: false }), 'wrong_kind')
  assert.equal(causeOf(base), 'wrong_app')
})

test('run columns come in the fixed order, others alphabetically', () => {
  assert.deepEqual(orderLabels(['zed', 'large-v2', 'small', 'abc', 'large']), ['small', 'large', 'large-v2', 'abc', 'zed'])
})
