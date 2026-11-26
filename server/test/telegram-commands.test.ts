import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HELP_TEXT, makeTelegram } from '../src/telegram.ts'
import { makeReminders } from '../src/reminders.ts'

type Call = { method: string; body: Record<string, any> }
const msg = (id: number, chat: number, text: string) => ({ update_id: id, message: { text, chat: { id: chat } } })

/** Fake Bot API. getUpdates hands out `inbox` once, after a short wait like a long poll. */
function setup(opts: { paired?: Record<string, number> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tgc-'))
  const file = join(dir, 'tg.json')
  writeFileSync(file, JSON.stringify({ pairings: opts.paired ?? { dev: 7 }, last: {}, offset: 0 }))
  const calls: Call[] = []
  const inbox: any[] = []
  let nextId = 1
  const f = (async (url: string, init: any) => {
    const method = String(url).split('/').pop()!
    calls.push({ method, body: JSON.parse(init.body) })
    if (method === 'getUpdates') await new Promise(r => setTimeout(r, 1))
    const result = method === 'getMe' ? { username: 'x' } : method === 'getUpdates' ? inbox.splice(0) : {}
    return { ok: true, json: async () => ({ ok: true, result }) }
  }) as unknown as typeof fetch
  const now = 10 * 3_600_000
  const tg = makeTelegram({ fetch: f, token: 't', file, pollSeconds: 0, now: () => now })
  const rem = makeReminders({ send: async () => ({ ok: true, text: 'Sent' }), paired: () => true, file: '', now: () => now, later: () => () => {} })
  tg.attachReminders({ list: d => rem.forDevice(d), cancel: (d, id) => rem.cancel(d, id) })

  const replies = () => calls.filter(c => c.method === 'sendMessage').map(c => c.body.text as string)
  /** Deliver messages, let the loop answer them, stop the loop. */
  async function say(...texts: [number, string][]) {
    for (const [chat, t] of texts) inbox.push(msg(nextId++, chat, t))
    tg.start()
    while (inbox.length) await new Promise(r => setTimeout(r, 2))
    await new Promise(r => setTimeout(r, 5))
    await tg.idle()
  }
  return { tg, rem, calls, replies, say }
}

test('/start and /help answer with the help text', async () => {
  const s = setup()
  await s.say([7, '/start'], [7, '/help'])
  assert.deepEqual(s.replies(), [HELP_TEXT, HELP_TEXT])
  assert.match(HELP_TEXT, /Pairing starts on the glasses/)
  assert.doesNotMatch(HELP_TEXT, /[\u2013\u2014@]/)
})

test('/reminders lists this chat reminders numbered with due times, soonest first', async () => {
  const s = setup()
  await s.rem.remind({ minutes: '30', text: 'call mum' }, 'dev')
  await s.rem.remind({ minutes: '5', text: 'tea' }, 'dev')
  await s.rem.remind({ minutes: '1', text: 'not mine' }, 'other')
  await s.say([7, '/reminders'])
  assert.deepEqual(s.replies(), ['1. tea (in 5 min, 10:05 UTC)\n2. call mum (in 30 min, 10:30 UTC)'])
})

test('/reminders with nothing waiting', async () => {
  const s = setup()
  await s.say([7, '/reminders'])
  assert.deepEqual(s.replies(), ['No reminders waiting.'])
})

test('/cancel <n> cancels that reminder; bad numbers are explained', async () => {
  const s = setup()
  await s.rem.remind({ minutes: '30', text: 'call mum' }, 'dev')
  await s.rem.remind({ minutes: '5', text: 'tea' }, 'dev')
  await s.say([7, '/cancel 1'], [7, '/cancel 9'], [7, '/cancel'], [7, '/cancel@some_bot 1'])
  assert.deepEqual(s.replies(), [
    'Cancelled: tea',
    'Send /cancel and a number from 1 to 1. See /reminders.',
    'Send /cancel and a number from 1 to 1. See /reminders.',
    'Cancelled: call mum',
  ])
  assert.equal(s.rem.pending().length, 0)
})

test('/unpair forgets the chat and its reminders; the glasses then see not_paired', async () => {
  const s = setup()
  await s.rem.remind({ minutes: '5', text: 'tea' }, 'dev')
  await s.say([7, '/unpair'])
  assert.match(s.replies()[0]!, /^Unpaired\. .* 1 waiting reminder cancelled\.$/)
  assert.deepEqual(s.tg.status('dev'), { paired: false })
  assert.equal(s.rem.pending().length, 0)
  assert.equal((await s.tg.send({ text: 'x' }, 'dev')).code, 'not_paired')
})

test('a chat that is not paired gets the help text only', async () => {
  const s = setup()
  await s.rem.remind({ minutes: '5', text: 'tea' }, 'dev')
  await s.say([99, '/reminders'], [99, '/cancel 1'], [99, '/unpair'], [99, '/whatever'])
  assert.deepEqual(s.replies(), [HELP_TEXT, HELP_TEXT, HELP_TEXT, HELP_TEXT])
  assert.equal(s.rem.pending().length, 1)
  assert.deepEqual(s.tg.status('dev'), { paired: true })
})

test('an unknown command from a paired chat gets the help text', async () => {
  const s = setup()
  await s.say([7, '/dance'])
  assert.deepEqual(s.replies(), [HELP_TEXT])
})

test('a pairing code still pairs, also as /start <code>', async () => {
  const s = setup({ paired: {} })
  const r = await s.tg.pair('dev')
  assert.ok(r.ok)
  await s.say([5, `/start ${r.code}`])
  assert.deepEqual(s.replies(), ['Paired with your glasses'])
  assert.deepEqual(s.tg.status('dev'), { paired: true })
})

test('commands are not stored: read returns the last real message, never /help', async () => {
  const s = setup()
  await s.say([7, 'buy milk'], [7, '/help'], [7, '/reminders'])
  assert.deepEqual(await s.tg.read({}, 'dev'), { ok: true, text: 'buy milk' })
  await s.say([7, '/cancel 1'])
  assert.equal((await s.tg.read({}, 'dev')).text, 'buy milk')
})

test('the loop runs only while a chat is paired or a code waits, and stops on idle()', async () => {
  const none = setup({ paired: {} })
  none.tg.start()
  await none.tg.idle()
  assert.equal(none.calls.filter(c => c.method === 'getUpdates').length, 0)

  const s = setup()
  s.tg.start()
  await new Promise(r => setTimeout(r, 20))
  assert.ok(s.calls.filter(c => c.method === 'getUpdates').length >= 2, 'keeps polling while paired')
  await s.tg.idle()
  const after = s.calls.length
  await new Promise(r => setTimeout(r, 20))
  assert.equal(s.calls.length, after, 'no polls after idle()')
  assert.ok(s.calls.every(c => c.method === 'getUpdates'), 'sent nothing on its own')
})

test('/unpair ends the loop when nothing else is waiting', async () => {
  const s = setup()
  s.tg.start()
  await new Promise(r => setTimeout(r, 5))
  s.tg.start() // a second start does not run a second loop
  await s.say([7, '/unpair'])
  await new Promise(r => setTimeout(r, 10))
  const after = s.calls.length
  await new Promise(r => setTimeout(r, 20))
  assert.equal(s.calls.length, after)
})

test('start() without a token does nothing', async () => {
  const calls: string[] = []
  const tg = makeTelegram({
    token: undefined,
    file: join(mkdtempSync(join(tmpdir(), 'tgc-')), 't.json'),
    fetch: (async (u: string) => (calls.push(u), {})) as unknown as typeof fetch,
  })
  tg.start()
  await tg.idle()
  assert.equal(calls.length, 0)
})
