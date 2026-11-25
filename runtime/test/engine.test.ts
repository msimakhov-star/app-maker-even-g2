import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, validateSpec, type AppSpec } from '@appmaker/shared'
import { newSession, runActions, type Io } from '../src/engine.ts'

const spec = (name: string): AppSpec => {
  const r = validateSpec(EXAMPLES[name])
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return r.spec
}

const fakeIo = (over: Partial<Io> = {}): Io & { calls: unknown[] } => {
  const calls: unknown[] = []
  return {
    calls,
    ask: async p => `answer to: ${p}`,
    call: async (connector, args) => (calls.push({ connector, args }), { ok: true, text: 'Sent' }),
    confirm: async () => true,
    listen: async () => '',
    random: () => 0,
    changed: () => {},
    ...over,
  }
}

test('push-ups: tap adds one, swipe down resets', async () => {
  const s = newSession(spec('push-ups'))
  const page = s.spec.pages.main!
  await runActions(s, page.on!.tap, fakeIo())
  await runActions(s, page.on!.tap, fakeIo())
  assert.equal(s.state.count, 2)
  await runActions(s, page.on!.swipe_down, fakeIo())
  assert.equal(s.state.count, 0)
})

test('push-ups: menu save fills {count} into the connector args', async () => {
  const s = newSession(spec('push-ups'))
  s.state.count = 12
  const io = fakeIo()
  await runActions(s, s.spec.pages.main!.menu![0]!.do, io)
  assert.deepEqual(io.calls, [{ connector: 'notion.append', args: { text: 'Push-ups: 12' } }])
  assert.equal(s.state.status, 'Sent')
})

test('running late: nothing is sent when the user cancels', async () => {
  const s = newSession(spec('running-late'))
  const io = fakeIo({ confirm: async () => false })
  await runActions(s, s.spec.pages.main!.on!.tap, io)
  assert.deepEqual(io.calls, [])
  assert.equal(s.state.status, 'Cancelled')
})

test('ask_ai stores the answer in state, with the prompt filled', async () => {
  const s = newSession({
    version: 2,
    name: 'Quiz',
    state: { topic: 'gravity', question: '' },
    start: 'main',
    pages: { main: { containers: [{ id: 't', type: 'text', text: '{question}' }] } },
  })
  await runActions(s, [{ do: 'ask_ai', prompt: 'One short question about {topic}', into: 'question' }], fakeIo())
  assert.equal(s.state.question, 'answer to: One short question about gravity')
})

test('sessions do not share state with the spec', () => {
  const sp = spec('push-ups')
  const s = newSession(sp)
  s.state.count = 5
  assert.equal(sp.state.count, 0)
})
