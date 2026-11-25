import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES } from '@appmaker/shared'
import { generateApp } from '../src/generate.ts'
import type { Llm } from '../src/llm.ts'

const good = EXAMPLES['push-ups']
const bad = { version: 1, name: 'x' }

/** A fake model that returns the given answers in order and records its inputs. */
function fake(...answers: unknown[]): Llm & { calls: { system: string; user: string }[] } {
  const calls: { system: string; user: string }[] = []
  return {
    name: 'fake',
    calls,
    async text(input) {
      calls.push(input)
      const a = answers[calls.length - 1]
      return typeof a === 'string' ? a : JSON.stringify(a)
    },
  }
}

test('spec path: valid on the first try', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: ['timer'] })
  const r = await generateApp({ request: 'count push-ups' }, llm)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
  assert.deepEqual(r.kind === 'spec' && r.missing, ['timer'])
  assert.match(llm.calls[0]!.system, /576x288/)
})

test('repair path: first spec invalid, second valid', async () => {
  const llm = fake({ kind: 'spec', spec: bad, missing: [] }, { kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: 'x' }, llm)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 2)
  assert.match(llm.calls[1]!.user, /rejected/)
  assert.match(llm.calls[1]!.user, /"name":"x"/)
})

test('still invalid after the repair ends in error', async () => {
  const r = await generateApp({ request: 'x' }, fake({ kind: 'spec', spec: bad }, { kind: 'spec', spec: bad }))
  assert.equal(r.kind, 'error')
  assert.equal(r.attempts, 2)
  assert.ok(r.kind === 'error' && r.errors.length > 0)
})

test('question path', async () => {
  const r = await generateApp({ request: 'a list' }, fake({ kind: 'question', question: 'Which list?', options: ['Shopping', 'Packing'] }))
  assert.deepEqual(r, { kind: 'question', question: 'Which list?', options: ['Shopping', 'Packing'], attempts: 1 })
})

test('with an answer, a second question is an error', async () => {
  const q = { kind: 'question', question: 'Which?', options: ['a', 'b'] }
  const llm = fake(q, q)
  const r = await generateApp({ request: 'a list', answer: 'Shopping' }, llm)
  assert.equal(r.kind, 'error')
  assert.match(llm.calls[0]!.user, /Shopping/)
})

test('cannot with a valid closest keeps it', async () => {
  const r = await generateApp(
    { request: 'snake' },
    fake({ kind: 'cannot', reason: 'No real-time games on the glasses.', closest: good, missing: ['realtime_game'] }),
  )
  assert.equal(r.kind, 'cannot')
  assert.ok(r.kind === 'cannot' && r.closest?.name)
  assert.equal(r.attempts, 1)
})

test('cannot with an invalid closest drops it without a repair call', async () => {
  const llm = fake({ kind: 'cannot', reason: 'No camera.', closest: bad, missing: ['camera'] })
  const r = await generateApp({ request: 'photo' }, llm)
  assert.equal(r.kind, 'cannot')
  assert.ok(r.kind === 'cannot' && r.closest === undefined && r.missing[0] === 'camera')
  assert.equal(llm.calls.length, 1)
})

test('JSON wrapped in a code fence and chatter parses', async () => {
  const text = 'Here you go:\n```json\n' + JSON.stringify({ kind: 'spec', spec: good, missing: [] }) + '\n```\nEnjoy.'
  const r = await generateApp({ request: 'x' }, fake(text))
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
})

test('braces in chatter after the object do not break parsing', async () => {
  const text = JSON.stringify({ kind: 'spec', spec: good, missing: [] }) + '\nNote: state looks like {count} here.'
  const r = await generateApp({ request: 'x' }, fake(text))
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
})

test('edit mode sends the current spec', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  await generateApp({ request: 'make it count by 5', current: good }, llm)
  assert.match(llm.calls[0]!.user, /Change this existing app/)
  assert.match(llm.calls[0]!.user, /Requested change: make it count by 5/)
})

test('null llm falls back to the keyword stub', async () => {
  const r = await generateApp({ request: 'count my reps' }, null)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
})

test('keyword stub maps the six home requests to their examples', async () => {
  const expected: Record<string, string> = {
    'Count my push-ups': 'Push-ups',
    'Shopping list by voice': 'Shopping list',
    '30 second rest timer': 'Rest timer',
    'Flip a coin': 'Coin flip',
    "Tell my group I'm late": 'Running late',
    'Carbonara step by step': 'Carbonara',
  }
  for (const [request, name] of Object.entries(expected)) {
    const r = await generateApp({ request }, null)
    assert.equal(r.kind === 'spec' && r.spec.name, name, request)
  }
})
