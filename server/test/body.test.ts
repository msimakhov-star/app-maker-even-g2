import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorReply, GENERIC_500, PublicError, readJsonBody } from '../src/body.ts'

async function* chunks(...parts: string[]) {
  for (const p of parts) yield Buffer.from(p)
}

test('a JSON body in several chunks is parsed', async () => {
  assert.deepEqual(await readJsonBody(chunks('{"request":', '"count"}')), { ok: true, value: { request: 'count' } })
})

test('an empty body is undefined, not an error', async () => {
  assert.deepEqual(await readJsonBody(chunks()), { ok: true, value: undefined })
  assert.deepEqual(await readJsonBody(chunks('  ')), { ok: true, value: undefined })
})

test('a malformed body is a 400, not a 500', async () => {
  const r = await readJsonBody(chunks('{"request": '))
  assert.equal(!r.ok && r.status, 400)
})

test('a body over the cap is a 413, and reading stops there', async () => {
  let read = 0
  async function* big() {
    for (let i = 0; i < 100; i++) {
      read++
      yield Buffer.alloc(100, 'a')
    }
  }
  const r = await readJsonBody(big(), 1000)
  assert.equal(!r.ok && r.status, 413)
  assert.ok(read <= 11, `stopped after ${read} chunks`)
})

test('only a PublicError shows its message; anything else is a generic 500', () => {
  assert.deepEqual(errorReply(new PublicError('Rate limit reached, try again shortly', 503)), {
    status: 503,
    json: { error: 'Rate limit reached, try again shortly' },
  })
  assert.deepEqual(errorReply(new Error('ENOENT: /Users/x/secret/path')), { status: 500, json: { error: GENERIC_500 } })
  assert.deepEqual(errorReply('weird'), { status: 500, json: { error: GENERIC_500 } })
})
