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

// ---- lint in the repair round ---------------------------------------------------

/** Valid, but the screen promises a tap that does nothing. */
const lying = { version: 2, name: 'Liar', state: {}, start: 'main', pages: { main: { containers: [{ id: 'a', type: 'text', text: 'Tap: start' }] } } }

test('lint findings trigger exactly one repair call that carries the finding', async () => {
  const llm = fake({ kind: 'spec', spec: lying, missing: [] }, { kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: 'x' }, llm)
  assert.equal(llm.calls.length, 2)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 2)
  assert.match(llm.calls[1]!.user, /valid, but these things on screen are not true/)
  assert.match(llm.calls[1]!.user, /Page "main" tells the wearer to tap/)
  assert.equal(r.lint?.first.length, 1)
  assert.deepEqual(r.lint?.left, [])
})

test('a clean first answer makes one call and carries no lint field', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: 'x' }, llm)
  assert.equal(llm.calls.length, 1)
  assert.equal(r.lint, undefined)
})

test('a second answer that still has findings is accepted and reports lint.left', async () => {
  const llm = fake({ kind: 'spec', spec: lying, missing: [] }, { kind: 'spec', spec: lying, missing: [] }, 'never reached')
  const r = await generateApp({ request: 'x' }, llm)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 2)
  assert.equal(llm.calls.length, 2)
  assert.equal(r.lint?.left.length, 1)
})

test('an invalid repair falls back to the valid first answer', async () => {
  const r = await generateApp({ request: 'x' }, fake({ kind: 'spec', spec: lying, missing: [] }, { kind: 'spec', spec: bad }))
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 2)
  assert.equal(r.lint?.left.length, 1)
})

test('lint looks at closest on a refusal and prefixes the path', async () => {
  const llm = fake({ kind: 'cannot', reason: 'No camera.', closest: lying, missing: ['camera'] }, { kind: 'cannot', reason: 'No camera.', closest: good, missing: ['camera'] })
  const r = await generateApp({ request: 'photo' }, llm)
  assert.equal(llm.calls.length, 2)
  assert.match(llm.calls[1]!.user, /closest\.pages\.main/)
  assert.equal(r.kind, 'cannot')
})

// ---- input hardening ------------------------------------------------------------

test('invalid current is an error with no model call', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: 'x', current: { version: 1 } }, llm)
  assert.equal(r.kind, 'error')
  assert.equal(llm.calls.length, 0)
  assert.ok(r.kind === 'error' && r.errors[0] === 'current: not a valid app spec' && r.errors.length > 1 && r.errors.length <= 4)
})

test('valid current reaches the prompt', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  await generateApp({ request: 'make it count by 5', current: good }, llm)
  assert.match(llm.calls[0]!.user, /"name":"Push-ups"/)
})

test('request too long is an error with no model call; the request is trimmed', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  const long = await generateApp({ request: 'a'.repeat(501) }, llm)
  assert.deepEqual(long, { kind: 'error', errors: ['request: at most 500 characters'], attempts: 0 })
  assert.equal(llm.calls.length, 0)
  await generateApp({ request: `  ${'a'.repeat(500)}  ` }, llm)
  assert.match(llm.calls[0]!.user, /Request \(from speech to text\): a{500}\n/)
})

test('a bad answer is an error with no model call', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  for (const answer of ['', '   ', 'a'.repeat(65), 5 as unknown as string]) {
    const r = await generateApp({ request: 'x', answer }, llm)
    assert.equal(r.kind, 'error')
  }
  assert.equal(llm.calls.length, 0)
})

// ---- instant examples -----------------------------------------------------------

test('an example request makes zero model calls', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: '  flip a COIN! ' }, llm)
  assert.equal(llm.calls.length, 0)
  assert.ok(r.kind === 'spec' && r.spec.name === 'Coin flip' && r.attempts === 0 && r.missing.length === 0)
})

test('all six example requests resolve to their example', async () => {
  const llm = fake()
  const names = ['Count my push-ups', 'Shopping list by voice', '30 second rest timer', 'Flip a coin', "Tell my group I'm late", 'Carbonara step by step']
  for (const request of names) assert.equal((await generateApp({ request }, llm)).kind, 'spec', request)
  assert.equal(llm.calls.length, 0)
})

test('a near miss goes to the model, and so do edits and answers', async () => {
  const ok = { kind: 'spec', spec: good, missing: [] }
  const llm = fake(ok, ok, ok)
  await generateApp({ request: 'count my pushups' }, llm)
  assert.equal(llm.calls.length, 1)
  await generateApp({ request: 'Flip a coin', current: good }, llm)
  assert.equal(llm.calls.length, 2)
  await generateApp({ request: 'Flip a coin', answer: 'heads' }, llm)
  assert.equal(llm.calls.length, 3)
})

test('{ examples: false } sends an example request to the model', async () => {
  const llm = fake({ kind: 'spec', spec: good, missing: [] })
  await generateApp({ request: 'Flip a coin' }, llm, { examples: false })
  assert.equal(llm.calls.length, 1)
})

test('a bare spec without the envelope is taken as the app, with no repair round', async () => {
  let calls = 0
  const llm: Llm = { name: 'fake', text: async () => (calls++, JSON.stringify(good)) }
  const r = await generateApp({ request: 'count my pushups' }, llm)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
  assert.equal(calls, 1)
})

test('a refusal whose closest app still lies after the repair keeps the refusal and drops the closest', async () => {
  const llm = fake({ kind: 'cannot', reason: 'No camera.', closest: lying, missing: [] }, { kind: 'cannot', reason: 'No camera.', closest: lying, missing: [] })
  const r = await generateApp({ request: 'read my receipt' }, llm)
  assert.equal(llm.calls.length, 2)
  assert.equal(r.kind, 'cannot')
  assert.equal(r.kind === 'cannot' && r.reason, 'No camera.')
  assert.equal(r.kind === 'cannot' && r.closest, undefined)
})

test('a refusal whose closest app is fixed by the repair keeps it', async () => {
  const llm = fake({ kind: 'cannot', reason: 'No camera.', closest: lying, missing: [] }, { kind: 'cannot', reason: 'No camera.', closest: good, missing: [] })
  const r = await generateApp({ request: 'read my receipt' }, llm)
  assert.equal(r.kind === 'cannot' && r.closest?.name, 'Push-ups')
})
