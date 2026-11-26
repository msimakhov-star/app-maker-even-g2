import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, validateSpec, type Action } from '../src/index.ts'

const app = (call: Record<string, unknown>) => ({
  version: 2,
  name: 'R',
  state: { mins: 10, status: '' },
  start: 'main',
  pages: { main: { containers: [{ id: 't', type: 'text', text: '{status}' }], on: { tap: [call as Action] } } },
})
const remind = (args: unknown, confirm = true) => app({ do: 'call', connector: 'telegram.remind', args, confirm, into: 'status' })
const errors = (spec: unknown) => {
  const r = validateSpec(spec)
  return r.ok ? [] : r.errors
}

test('telegram.remind: a literal or templated minutes value with text is valid', () => {
  assert.deepEqual(errors(remind({ minutes: '10', text: 'Stretch' })), [])
  assert.deepEqual(errors(remind({ minutes: '{mins}', text: 'Stretch' })), [])
  assert.deepEqual(errors(EXAMPLES['remind-me']), [])
})

test('telegram.remind: it writes, so confirm must be true', () => {
  assert.match(errors(remind({ minutes: '10', text: 'x' }, false)).join(), /confirm must be true/)
})

test('telegram.remind: minutes and text are required, minutes within one day', () => {
  assert.match(errors(remind({ text: 'x' })).join(), /needs minutes/)
  assert.match(errors(remind({ minutes: '10' })).join(), /needs the reminder text/)
  for (const bad of ['0', '-5', '1.5', 'soon', '1441'])
    assert.match(errors(remind({ minutes: bad, text: 'x' })).join(), /whole minutes from 1 to 1440/, bad)
  assert.match(errors(remind({ minutes: '5', text: 'x'.repeat(201) })).join(), /at most 200/)
})
