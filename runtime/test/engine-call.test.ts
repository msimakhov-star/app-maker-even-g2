// What the wearer sees while a send or ask is slow, and when it fails (issue #108).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newSession, runActions, type Io, type Session } from '../src/engine.ts'

const fakeIo = (over: Partial<Io> = {}): Io => ({
  ask: async () => '',
  call: async () => ({ ok: true, text: '' }),
  confirm: async () => true,
  listen: async () => '',
  random: () => 0,
  changed: () => {},
  ...over,
})

const session = (): Session =>
  newSession({
    version: 2,
    name: 'T',
    state: { out: '', after: '' },
    start: 'main',
    pages: { main: { containers: [{ id: 't', type: 'text', text: 'x' }] } },
  })

const send = { do: 'call', connector: 'telegram.send', args: { text: 'hi' }, into: 'out' } as const
const later = { do: 'set', key: 'after', to: 'ran' } as const

test('a held call shows the sending text, then the result', async () => {
  const s = session()
  let release!: (v: { ok: boolean; text: string }) => void
  const seen: unknown[] = []
  const io = fakeIo({
    call: () => new Promise(r => (release = r)),
    changed: () => seen.push(s.state.out),
  })
  const done = runActions(s, [send], io)
  await Promise.resolve()
  assert.equal(s.state.out, 'Sending...')
  assert.deepEqual(seen, ['Sending...'])
  release({ ok: true, text: 'Sent' })
  await done
  assert.equal(s.state.out, 'Sent')
})

test('a thrown call writes the failure text, redraws, rethrows and stops the sequence', async () => {
  const s = session()
  let redraws = 0
  const io = fakeIo({
    call: async () => {
      throw new Error('boom')
    },
    changed: () => redraws++,
  })
  await assert.rejects(runActions(s, [send, later], io), /boom/)
  assert.equal(s.state.out, 'Could not send')
  assert.equal(s.state.after, '')
  assert.equal(redraws, 2)
})

test('a thrown call without into still redraws and rethrows', async () => {
  let redraws = 0
  const io = fakeIo({
    call: async () => {
      throw new Error('boom')
    },
    changed: () => redraws++,
  })
  await assert.rejects(runActions(session(), [{ do: 'call', connector: 'telegram.send', args: { text: 'hi' } }], io), /boom/)
  assert.equal(redraws, 1)
})

test('a thrown ask replaces the waiting dots', async () => {
  const s = session()
  const io = fakeIo({
    ask: async () => {
      throw new Error('down')
    },
  })
  await assert.rejects(runActions(s, [{ do: 'ask_ai', prompt: 'hi', into: 'out' }, later], io), /down/)
  assert.equal(s.state.out, 'Could not get an answer')
  assert.equal(s.state.after, '')
})

test('a successful ask and a cancelled send are unchanged', async () => {
  const s = session()
  await runActions(s, [{ do: 'ask_ai', prompt: 'hi', into: 'out' }], fakeIo({ ask: async () => 'Answer' }))
  assert.equal(s.state.out, 'Answer')
  await runActions(s, [{ ...send, confirm: true }], fakeIo({ confirm: async () => false }))
  assert.equal(s.state.out, 'Cancelled')
})

test('a long text is clipped in the confirm question', async () => {
  const questions: string[] = []
  const io = fakeIo({ confirm: async q => (questions.push(q), false) })
  await runActions(
    session(),
    [{ do: 'call', connector: 'telegram.send', args: { text: 'x'.repeat(500) }, confirm: true }],
    io,
  )
  assert.ok(questions[0]!.length < 260)
  assert.ok(questions[0]!.endsWith('..."'))
})

test('a short text is quoted whole in the confirm question', async () => {
  const questions: string[] = []
  const io = fakeIo({ confirm: async q => (questions.push(q), false) })
  await runActions(session(), [{ ...send, confirm: true }], io)
  assert.equal(questions[0], 'Send to Telegram?\n"hi"')
})

test('a held read connector shows the loading text, a thrown one says it could not load', async () => {
  const read = { do: 'call', connector: 'telegram.read', into: 'out' } as const
  const s = session()
  let release!: (v: { ok: boolean; text: string }) => void
  const io = fakeIo({ call: () => new Promise(r => (release = r)) })
  const done = runActions(s, [read], io)
  await Promise.resolve()
  assert.equal(s.state.out, 'Loading...')
  release({ ok: true, text: 'msgs' })
  await done
  assert.equal(s.state.out, 'msgs')
  const s2 = session()
  await assert.rejects(
    runActions(s2, [read, later], fakeIo({ call: async () => { throw new Error('boom') } })),
    /boom/,
  )
  assert.equal(s2.state.out, 'Could not load')
  assert.equal(s2.state.after, '')
})
