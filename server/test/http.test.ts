import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { connect, type AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createApp } from '../src/app.ts'
import { routes, MAX_ASK_PROMPT_CHARS } from '../src/routes.ts'
import { DEFAULTS, Lock } from '../src/lock.ts'

let server: Server
let port: number
let auth: string

before(async () => {
  const lock = new Lock({ ...DEFAULTS })
  const r = lock.register('1.2.3.4')
  assert.ok(r.ok)
  auth = `Device ${r.creds.id}.${r.creds.secret}`
  server = createApp({ lock, routes })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  port = (server.address() as AddressInfo).port
})
after(() => server.close())

/** Sends raw bytes, so a request target fetch() would refuse to build can be tried. */
function raw(request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.end(request))
    let out = ''
    socket.on('data', d => (out += d))
    socket.on('close', () => resolve(out))
    socket.on('error', reject)
  })
}

const status = (reply: string) => Number(/^HTTP\/1\.1 (\d+)/.exec(reply)?.[1])

async function post(path: string, body: unknown) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: JSON.stringify(body),
  })
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}

test('a malformed request target answers 400 and the server keeps serving', async () => {
  assert.equal(status(await raw('GET http://[bad/ HTTP/1.1\r\nHost: localhost\r\n\r\n')), 400)
  assert.equal(status(await raw('POST http://[bad/device HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n')), 400)
  const ok = await fetch(`http://127.0.0.1:${port}/health`)
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), { ok: true })
})

test('the Host check runs before the URL is parsed', async () => {
  const reply = await raw('GET http://[bad/ HTTP/1.1\r\nHost: evil.example\r\n\r\n')
  assert.equal(status(reply), 403)
  assert.match(reply, /"code":"host"/)
})

test('POST /device still registers a device', async () => {
  const res = await fetch(`http://127.0.0.1:${port}/device`, { method: 'POST' })
  assert.equal(res.status, 200)
  const creds = (await res.json()) as { id: string; secret: string }
  assert.ok(creds.id && creds.secret)
})

test('/call answers 400 unless args is absent or an object of strings', async () => {
  for (const args of [{ minutes: 5 }, [], 'x', 7, { text: null }]) {
    const r = await post('/call', { connector: 'telegram.remind', args })
    assert.equal(r.status, 400, JSON.stringify(args))
    assert.equal(r.json.ok, false)
  }
  const unknown = await post('/call', { connector: 'nope' })
  assert.equal(unknown.status, 200)
  assert.deepEqual(unknown.json, { ok: false, text: 'Unknown connector nope' })
})

test('/ask answers 400 over the prompt cap, before any model is called', async () => {
  const r = await post('/ask', { prompt: 'x'.repeat(MAX_ASK_PROMPT_CHARS + 1) })
  assert.equal(r.status, 400)
  assert.match(String(r.json.error), /at most/)
})
