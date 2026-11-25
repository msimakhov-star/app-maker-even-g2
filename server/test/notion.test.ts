import { test } from 'node:test'
import assert from 'node:assert/strict'
import { API_TIMEOUT_MS, NOTION_VERSION, TEXT_CAP, makeNotion, stamp } from '../src/notion.ts'

type Seen = { url: string; init: any }
const SECRET = 'secret_abc123'
const when = new Date(2026, 10, 25, 14, 5)

function fake(status = 200, opts: { hang?: boolean; throws?: boolean } = {}) {
  const seen: Seen[] = []
  const f = (async (url: string, init: any) => {
    seen.push({ url: String(url), init })
    if (opts.throws) throw new Error(`offline ${SECRET}`)
    if (opts.hang) return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason)))
    return { ok: status < 300, status, json: async () => ({}) }
  }) as unknown as typeof fetch
  return { f, seen }
}
const mk = (f: typeof fetch, extra = {}) => makeNotion({ fetch: f, token: SECRET, pageId: 'page-1', now: () => when, ...extra })

test('request: URL, method, headers and body', async () => {
  const { f, seen } = fake()
  assert.deepEqual(await mk(f).append({ text: '  12 push-ups ' }), { ok: true, text: 'Saved to Notion' })
  assert.equal(seen.length, 1)
  const { url, init } = seen[0]!
  assert.equal(url, 'https://api.notion.com/v1/blocks/page-1/children')
  assert.equal(init.method, 'PATCH')
  assert.equal(init.headers.Authorization, `Bearer ${SECRET}`)
  assert.equal(init.headers['Notion-Version'], NOTION_VERSION)
  assert.equal(NOTION_VERSION, '2026-03-11')
  assert.equal(init.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(init.body), {
    children: [{ type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: '25 Nov 14:05 12 push-ups' } }] } }],
  })
})

test('stamp is short and local', () => {
  assert.equal(stamp(when), '25 Nov 14:05')
})

test('text: empty is rejected without a call, long text is capped', async () => {
  const { f, seen } = fake()
  const n = mk(f)
  for (const args of [{ text: '   ' }, { text: '' }, {} as Record<string, string>]) assert.deepEqual(await n.append(args), { ok: false, text: 'Nothing to save' })
  assert.equal(seen.length, 0)
  await n.append({ text: 'x'.repeat(5000) })
  const content = JSON.parse(seen[0]!.init.body).children[0].paragraph.rich_text[0].text.content as string
  assert.equal(content, `25 Nov 14:05 ${'x'.repeat(TEXT_CAP)}`)
  assert.ok(content.length <= 2000)
})

test('error mapping: 401, 403, 404, other statuses', async () => {
  const cases: [number, string][] = [
    [401, 'Notion token is not valid'],
    [403, 'Notion integration has no access to the page'],
    [404, 'Share the Notion page with the integration'],
    [400, 'Notion could not save this'],
    [429, 'Notion could not save this'],
    [500, 'Notion could not save this'],
  ]
  for (const [status, text] of cases) {
    assert.deepEqual(await mk(fake(status).f).append({ text: 'a' }), { ok: false, text }, String(status))
  }
})

test('no env: token or page missing', async () => {
  const { f, seen } = fake()
  const msg = { ok: false, text: 'Notion is not connected on this server' }
  assert.deepEqual(await mk(f, { token: undefined }).append({ text: 'a' }), msg)
  assert.deepEqual(await mk(f, { pageId: undefined }).append({ text: 'a' }), msg)
  assert.deepEqual(await mk(f, { token: ' ' }).append({ text: 'a' }), msg)
  assert.equal(seen.length, 0)
})

test('network failure is clean and never echoes the token', async () => {
  const r = await mk(fake(200, { throws: true }).f).append({ text: 'a' })
  assert.deepEqual(r, { ok: false, text: 'Notion could not save this' })
  assert.ok(!JSON.stringify(r).includes(SECRET))
})

test('every result text is under 60 characters and free of the token', async () => {
  const texts = [200, 401, 403, 404, 500].map(async s => (await mk(fake(s).f).append({ text: 'a' })).text)
  texts.push((async () => (await mk(fake().f, { token: undefined }).append({ text: 'a' })).text)())
  texts.push((async () => (await mk(fake().f).append({ text: '' })).text)())
  for (const t of await Promise.all(texts)) {
    assert.ok(t.length < 60, t)
    assert.ok(!t.includes(SECRET))
  }
})

test('timeout: the 10 second abort fires', async () => {
  assert.equal(API_TIMEOUT_MS, 10_000)
  const t0 = Date.now()
  const r = await mk(fake(200, { hang: true }).f).append({ text: 'a' })
  assert.deepEqual(r, { ok: false, text: 'Notion took too long to answer' })
  assert.ok(Date.now() - t0 >= API_TIMEOUT_MS - 200)
})
