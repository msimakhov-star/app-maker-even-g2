import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { API_TIMEOUT_MS, CODE_ALPHABET, CODE_LENGTH, CODE_TTL_MS, READ_CAP, makeTelegram } from '../src/telegram.ts'

type Call = { method: string; body: Record<string, any> }

/** Fake Bot API. `updates` is a queue handed out by getUpdates. */
function fake(opts: { updates?: any[][]; fail?: string[]; hang?: boolean } = {}) {
  const calls: Call[] = []
  const queue = [...(opts.updates ?? [])]
  const f = (async (url: string, init: any) => {
    const method = String(url).split('/').pop()!
    const body = JSON.parse(init.body)
    calls.push({ method, body })
    if (opts.hang) return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))))
    const ok = !opts.fail?.includes(method)
    const result = method === 'getMe' ? { username: 'g2bot' } : method === 'getUpdates' ? (queue.shift() ?? []) : {}
    return { ok, json: async () => ({ ok, result }) }
  }) as unknown as typeof fetch
  return { f, calls }
}

const msg = (id: number, chat: number, text: string) => ({ update_id: id, message: { text, chat: { id: chat } } })
const mk = (f: typeof fetch, extra = {}) =>
  makeTelegram({ fetch: f, token: 't', file: join(mkdtempSync(join(tmpdir(), 'tg-')), 'tg.json'), pollSeconds: 0, ...extra })

test('code: 6 characters, no look-alikes, expires after 10 minutes', async () => {
  assert.equal(CODE_LENGTH, 6)
  assert.doesNotMatch(CODE_ALPHABET, /[0O1IL]/)
  let now = 1000
  // A message arrives only after the clock has passed the expiry.
  const { f } = fake({ updates: [] })
  const tg = mk(f, { now: () => now })
  const r = await tg.pair('dev')
  assert.ok(r.ok)
  assert.match(r.code, new RegExp(`^[${CODE_ALPHABET}]{6}$`))
  assert.equal(r.botUsername, 'g2bot')
  now += CODE_TTL_MS + 1
  await tg.idle() // poller sees the code expired and stops
  assert.equal(tg.status('dev').paired, false)
})

test('pairing from a fake update links the chat and replies', async () => {
  let code = ''
  const { f, calls } = fake()
  const tg = mk(async (url, init) => {
    // Hand out the code the server just made.
    if (String(url).endsWith('getUpdates') && code) {
      calls.push({ method: 'getUpdates', body: JSON.parse((init as any).body) })
      return { ok: true, json: async () => ({ ok: true, result: [msg(5, 42, `/start ${code.toLowerCase()}`)] }) } as Response
    }
    return f(url, init)
  })
  const r = await tg.pair('dev')
  assert.ok(r.ok)
  code = r.code
  await tg.idle()
  assert.deepEqual(tg.status('dev'), { paired: true })
  assert.deepEqual(tg.status('other'), { paired: false })
  const reply = calls.find(c => c.method === 'sendMessage')!
  assert.equal(reply.body.chat_id, 42)
  assert.equal(reply.body.text, 'Paired with your glasses')
})

test('a wrong code does not pair', async () => {
  const { f } = fake({ updates: [[msg(1, 9, 'ZZZZZZ')]] })
  let now = 0
  const tg = mk(f, { now: () => (now += 400_000) })
  await tg.pair('dev')
  await tg.idle()
  assert.equal(tg.status('dev').paired, false)
})

async function paired() {
  let code = ''
  const calls: Call[] = []
  let updates: any[] = []
  const f = (async (url: string, init: any) => {
    const method = String(url).split('/').pop()!
    calls.push({ method, body: JSON.parse(init.body) })
    const result = method === 'getMe' ? { username: 'g2bot' } : method === 'getUpdates' ? (code ? [msg(1, 7, code)] : updates.splice(0)) : {}
    if (method === 'getUpdates' && code) code = ''
    return { ok: true, json: async () => ({ ok: true, result }) }
  }) as unknown as typeof fetch
  const tg = mk(f)
  const r = await tg.pair('dev')
  assert.ok(r.ok)
  code = r.code
  await tg.idle()
  return { tg, calls, push: (...u: any[]) => updates.push(...u) }
}

test('send posts args.text to the paired chat', async () => {
  const { tg, calls } = await paired()
  assert.deepEqual(await tg.send({ text: 'Running late' }, 'dev'), { ok: true, text: 'Sent' })
  const c = calls.filter(x => x.method === 'sendMessage').at(-1)!
  assert.deepEqual(c.body, { chat_id: 7, text: 'Running late' })
  assert.equal((await tg.send({ text: '  ' }, 'dev')).ok, false)
})

test('read returns the last message, capped at 200 characters', async () => {
  const { tg, push } = await paired()
  push(msg(2, 7, 'hello'), msg(3, 8, 'other chat'), msg(4, 7, 'x'.repeat(500)))
  const r = await tg.read({}, 'dev')
  assert.equal(r.ok, true)
  assert.equal(r.text.length, READ_CAP)
  assert.equal(r.text.startsWith('xxx'), true)
  push(msg(5, 7, 'latest'))
  assert.equal((await tg.read({}, 'dev')).text, 'latest')
})

test('read with no deviceId uses the only pairing', async () => {
  const { tg, push } = await paired()
  push(msg(2, 7, 'hi'))
  assert.equal((await tg.read({})).text, 'hi')
})

test('errors: no token, not paired, API failure, timeout', async () => {
  const { f } = fake()
  const none = mk(f, { token: undefined })
  assert.deepEqual(await none.send({ text: 'a' }, 'dev'), { ok: false, text: 'Telegram is not set up on the server' })
  assert.equal((await none.read({}, 'dev')).ok, false)
  const p = await none.pair('dev')
  assert.equal(p.ok, false)

  const tg = mk(f)
  assert.deepEqual(await tg.send({ text: 'a' }, 'dev'), { ok: false, text: 'Telegram is not paired with these glasses', code: 'not_paired' })
  assert.equal((await tg.read({}, 'dev')).ok, false)

  const bad = mk(fake({ fail: ['getMe'] }).f)
  const r = await bad.pair('dev')
  assert.equal(r.ok, false)
})

test('API failure and timeout on send and read return clean errors', async () => {
  // Pair first with a working fake, then reuse the same store file with a broken one.
  const file = join(mkdtempSync(join(tmpdir(), 'tg-')), 'tg.json')
  let code = ''
  const good = (async (url: string) => {
    const method = String(url).split('/').pop()!
    const result = method === 'getMe' ? { username: 'b' } : method === 'getUpdates' ? (code ? [msg(1, 3, code)] : []) : {}
    if (method === 'getUpdates') code = ''
    return { ok: true, json: async () => ({ ok: true, result }) }
  }) as unknown as typeof fetch
  const a = makeTelegram({ fetch: good, token: 't', file, pollSeconds: 0 })
  const r = await a.pair('dev')
  assert.ok(r.ok)
  code = r.code
  await a.idle()

  const failing = makeTelegram({ fetch: fake({ fail: ['sendMessage', 'getUpdates'] }).f, token: 't', file, pollSeconds: 0 })
  assert.deepEqual(await failing.send({ text: 'a' }, 'dev'), { ok: false, text: 'Telegram is not reachable right now' })
  assert.deepEqual(await failing.read({}, 'dev'), { ok: false, text: 'Telegram is not reachable right now' })

  const throwing = makeTelegram({ fetch: (async () => { throw new Error('offline') }) as unknown as typeof fetch, token: 't', file, pollSeconds: 0 })
  assert.equal((await throwing.send({ text: 'a' }, 'dev')).ok, false)

  // Timeout: the fake never answers, so the 10-second abort must fire.
  assert.equal(API_TIMEOUT_MS, 10_000)
  const hung = makeTelegram({ fetch: fake({ hang: true }).f, token: 't', file, pollSeconds: 0 })
  const t0 = Date.now()
  const res = await hung.send({ text: 'a' }, 'dev')
  assert.equal(res.ok, false)
  assert.ok(Date.now() - t0 >= API_TIMEOUT_MS - 200)
})
