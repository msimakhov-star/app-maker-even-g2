import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES } from '@appmaker/shared'
import { buildSystemPrompt, generateApp } from '../src/generate.ts'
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

// ---- closing brackets the model got wrong (#83) ---------------------------------

/** A one-page phrase list, as the model wrote it on 26 Nov, ending with the given closers. */
const phrases = (tail: string) =>
  '{"kind":"spec","spec":{"version":2,"name":"Spanish","state":{},"start":"main","pages":{"main":{"containers":[{"id":"t","type":"list","items":["Hola - Hello","La cuenta - The bill"' +
  tail

test('a dropped containers bracket is rebuilt and costs no repair round', async () => {
  const llm = fake(phrases(']}}}},"missing":[]}'))
  const r = await generateApp({ request: 'spanish phrases' }, llm)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
  assert.equal(llm.calls.length, 1)
})

test('a closer swapped for a brace is rebuilt', async () => {
  const r = await generateApp({ request: 'spanish phrases' }, fake(phrases(']}}}}},"missing":[]}')))
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
})

test('a missing final brace is rebuilt, also before a code fence', async () => {
  for (const tail of [']}]}}},"missing":[]', ']}]}}},"missing":[]\n```\n'])
    assert.equal((await generateApp({ request: 'spanish phrases' }, fake(phrases(tail)))).attempts, 1, tail)
})

test('closeBrackets leaves strings alone and refuses what it cannot fix', async () => {
  const { closeBrackets } = await import('../src/generate.ts')
  assert.equal(closeBrackets('{"a":["}]"]}'), '{"a":["}]"]}')
  assert.equal(closeBrackets('{"a":[1}'), '{"a":[1]}')
  assert.equal(closeBrackets('{"a":"cut off'), undefined)
  assert.equal(closeBrackets('{"a":1}}'), '{"a":1}')
  assert.equal(closeBrackets('{"a":1]'), undefined)
})

test('a first answer cut off inside a string still goes to the repair round, with its error kept', async () => {
  const llm = fake('{"kind":"spec","spec":{"name":"Spa', { kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: 'x' }, llm)
  assert.equal(r.attempts, 2)
  assert.deepEqual(r.firstErrors, ['answer: not valid JSON (unterminated JSON object in the answer)'])
})

test('firstErrors carries the validator errors of a rejected first answer, and is absent otherwise', async () => {
  const r = await generateApp({ request: 'x' }, fake({ kind: 'spec', spec: bad, missing: [] }, { kind: 'spec', spec: good, missing: [] }))
  assert.ok(r.firstErrors?.some(e => e.startsWith('version')))
  const clean = await generateApp({ request: 'x' }, fake({ kind: 'spec', spec: good, missing: [] }))
  assert.equal(clean.firstErrors, undefined)
  const failed = await generateApp({ request: 'x' }, fake({ kind: 'spec', spec: bad }, { kind: 'spec', spec: bad }))
  assert.equal(failed.kind, 'error')
  assert.ok(failed.firstErrors?.length)
})

// ---- state written last (#83) ---------------------------------------------------

test('the prompt shows every example with state as its last field, and asks for that', () => {
  const system = buildSystemPrompt()
  for (const name of Object.keys(EXAMPLES)) {
    const line = system.split('\n')[system.split('\n').indexOf(`${name}:`) + 1]!
    assert.deepEqual(Object.keys(JSON.parse(line)).at(-1), 'state', name)
  }
  assert.match(system, /Write "state" as the LAST field of the spec/)
})

test('state that slipped out of spec into the envelope is put back, with no repair round', async () => {
  const { state, ...rest } = good as Record<string, unknown>
  const llm = fake({ kind: 'spec', spec: rest, state, missing: [] })
  const r = await generateApp({ request: 'x' }, llm)
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
  assert.deepEqual(r.kind === 'spec' && r.spec.state, state)
})

test('a bare spec closed one brace early, before its state, keeps that state', async () => {
  const { state, ...rest } = good as Record<string, unknown>
  // As the model wrote it: the spec is closed after pages, then state follows with the brace that was meant.
  const early = JSON.stringify(rest) + ',"state":' + JSON.stringify(state) + '}'
  const r = await generateApp({ request: 'x' }, fake(early))
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 1)
  assert.deepEqual(r.kind === 'spec' && r.spec.state, state)
})

test('a spec with its own state ignores a state beside it', async () => {
  const r = await generateApp({ request: 'x' }, fake({ kind: 'spec', spec: good, state: { evil: 1 }, missing: [] }))
  assert.ok(r.kind === 'spec' && !('evil' in r.spec.state))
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

test('an answer cut off after a bare value is not rebuilt', async () => {
  const { closeBrackets, extractJson } = await import('../src/generate.ts')
  for (const cut of ['{"state":{"left":3', '{"state":{"on":tru', '{"state":{"n":-', '{"state":{"a":1,'])
    assert.equal(closeBrackets(cut), undefined, cut)
  assert.throws(() => extractJson('{"kind":"spec","spec":{"state":{"left":3'))
  // A cut after a closing quote or bracket is still rebuilt.
  assert.equal(closeBrackets('{"state":{"a":[1]'), '{"state":{"a":[1]}}')
})

test('a rebuilt answer that swallowed the next page is refused', async () => {
  const { extractJson } = await import('../src/generate.ts')
  // The brace of page a was dropped, so a rebuild would make b a member of a.
  const dropped = '{"pages":{"a":{"containers":[],"b":{"containers":[]}}}'
  assert.throws(() => extractJson(dropped))
  // The same answer with its brace in place is untouched.
  assert.deepEqual(extractJson('{"pages":{"a":{"containers":[]},"b":{"containers":[]}}}'), { pages: { a: { containers: [] }, b: { containers: [] } } })
})

test('a valid answer is never touched by the repair', async () => {
  const { extractJson } = await import('../src/generate.ts')
  // Chatter after a valid object, even chatter with braces and quotes, is not a closer problem.
  assert.deepEqual(extractJson('{"a":{"b":"x},\\"y"}}\nNote: {"c":1}'), { a: { b: 'x},"y' } })
  assert.deepEqual(extractJson('```json\n{"a":[1,2]}\n```'), { a: [1, 2] })
  // A comma and a quoted key after a valid object can look like an early close, but the plain parse stands.
  assert.deepEqual(extractJson('{"kind":"spec","spec":{"x":1}}, "and that is all"'), { kind: 'spec', spec: { x: 1 } })
  assert.deepEqual(extractJson('{"a":1},"b"'), { a: 1 })
  // A real early close is still repaired.
  assert.deepEqual(extractJson('{"pages":{"a":{"containers":[]}}},"state":{"n":1}}'), { pages: { a: { containers: [] } }, state: { n: 1 } })
})

// ---- time budget (#101) ------------------------------------------------------------

import { anthropicLlm, type MessagesClient } from '../src/llm.ts'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const rejected = { kind: 'spec', spec: bad, missing: [] }

/** A model that takes `ms` per call and records the budget each call was given. */
function slow(ms: number, ...answers: unknown[]): Llm & { budgets: (number | undefined)[] } {
  const budgets: (number | undefined)[] = []
  return {
    name: 'slow',
    budgets,
    async text({ budgetMs }) {
      budgets.push(budgetMs)
      await sleep(ms)
      return JSON.stringify(answers[budgets.length - 1])
    },
  }
}

test('budget: a fast model still gets its repair round, with the time that is left', async () => {
  const llm = slow(5, rejected, { kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: 'x' }, llm, { budgetMs: 1000, minRepairMs: 100 })
  assert.equal(r.kind, 'spec')
  assert.equal(r.attempts, 2)
  assert.equal(llm.budgets[0], 1000)
  assert.ok(llm.budgets[1]! < 1000 && llm.budgets[1]! >= 100)
})

test('budget: too little time left skips the repair and says so', async () => {
  const llm = slow(60, rejected, { kind: 'spec', spec: good, missing: [] })
  const r = await generateApp({ request: 'x' }, llm, { budgetMs: 100, minRepairMs: 80 })
  assert.equal(llm.budgets.length, 1)
  assert.equal(r.kind, 'error')
  assert.equal(r.attempts, 1)
  assert.match(r.kind === 'error' ? r.errors.join(' ') : '', /ran out of time/)
})

test('budget: the endpoint answers before the deadline even when the model never does', async () => {
  // A client that only ends when its abort signal fires, like the SDK does.
  const client: MessagesClient = {
    messages: {
      create: (_body, options) =>
        new Promise((_res, rej) => options?.signal?.addEventListener('abort', () => rej(new Error('aborted')))),
    },
  }
  const t = Date.now()
  await assert.rejects(generateApp({ request: 'x' }, anthropicLlm('k', 'm', client, {}), { budgetMs: 150 }), /took too long|Anthropic|aborted/)
  assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`)
})

test('the early-close repair never changes a member of a valid answer', async () => {
  const { extractJson } = await import('../src/generate.ts')
  // A valid spec that already has state, followed by a second state: the plain parse stands.
  assert.deepEqual(extractJson('{"pages":{"a":{"containers":[]}},"state":{"n":1}},"state":{"n":99}}'), { pages: { a: { containers: [] } }, state: { n: 1 } })
  // A valid envelope followed by a different missing list: the plain parse stands.
  assert.deepEqual(extractJson('{"kind":"spec","spec":{"x":1},"missing":["camera"]},"missing":[]}'), { kind: 'spec', spec: { x: 1 }, missing: ['camera'] })
})

test('a rebuild that would lose handlers or move members into the wrong object is refused', async () => {
  const { extractJson } = await import('../src/generate.ts')
  const { state, ...rest } = EXAMPLES['remind-me'] as unknown as Record<string, unknown>
  // Envelope with state written last, and a `]` swapped for `}` after swipe_up's action.
  const envelope = JSON.stringify({ kind: 'spec', spec: { ...rest, state }, missing: [] })
  assert.ok(envelope.includes('"by":5}]'))
  const slipped = envelope.replace('"by":5}]', '"by":5}}')
  // The rebuild would close `on` after swipe_up, so tap and swipe_down would become unknown page keys.
  assert.throws(() => extractJson(slipped))
  const llm = fake(slipped, slipped)
  const r = await generateApp({ request: 'remind me later' }, llm, { examples: false })
  assert.ok(!(r.kind === 'spec' && !('tap' in (r.spec.pages.main?.on ?? {}))), 'no spec without its tap handler')
  // One dropped brace after the state moves `missing` into spec as an unknown key: refused too.
  const early = JSON.stringify({ kind: 'spec', spec: { ...rest, state }, missing: [] }).replace('"missing":[]', '"missing":[]').replace(/\}\},"missing"/, '},"missing"')
  assert.throws(() => extractJson(early))
})
