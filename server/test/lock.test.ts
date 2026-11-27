import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DailyCounter, DEFAULTS, DeviceStore, Lock, lockConfig, parseAuth, type LockConfig } from '../src/lock.ts'

const config = (over: Partial<LockConfig> = {}): LockConfig => ({ ...DEFAULTS, ...over })
const auth = (c: { id: string; secret: string }) => `Device ${c.id}.${c.secret}`

function registered(lock: Lock) {
  const r = lock.register('1.2.3.4')
  assert.ok(r.ok)
  return r.creds
}

test('public routes need no device', () => {
  const lock = new Lock(config())
  assert.deepEqual(lock.admit('GET /health', undefined), { ok: true })
  assert.deepEqual(lock.admit('POST /device', undefined), { ok: true })
})

test('every other route answers 401 without a device, with a wrong secret, or an unknown id', () => {
  const lock = new Lock(config())
  const creds = registered(lock)
  for (const header of [undefined, '', 'Bearer x', auth({ ...creds, secret: 'wrong' }), auth({ id: 'nobody', secret: creds.secret })]) {
    const gate = lock.admit('POST /generate', header)
    assert.equal(gate.ok, false, String(header))
    assert.equal(!gate.ok && gate.status, 401)
    assert.equal(!gate.ok && gate.json.code, 'device')
  }
  assert.deepEqual(lock.admit('POST /generate', auth(creds)), { ok: true, device: creds.id })
})

test('metered routes answer 429 over the daily cap, per device and per route', () => {
  const lock = new Lock(config({ caps: { generate: 2, ask: 1, stt: 1, call: 1 } }))
  const a = registered(lock)
  const b = registered(lock)
  assert.ok(lock.admit('POST /generate', auth(a)).ok)
  assert.ok(lock.admit('POST /generate', auth(a)).ok)
  const over = lock.admit('POST /generate', auth(a))
  assert.equal(!over.ok && over.status, 429)
  assert.equal(!over.ok && over.json.code, 'cap')
  assert.ok(lock.admit('POST /generate', auth(b)).ok, 'another device has its own count')
  assert.ok(lock.admit('POST /ask', auth(a)).ok, 'another route has its own count')
})

test('the count starts again the next UTC day', () => {
  let now = new Date('2026-11-26T23:59:00Z')
  const counter = new DailyCounter(() => now)
  assert.ok(counter.take('k', 1))
  assert.equal(counter.take('k', 1), false)
  now = new Date('2026-11-27T00:00:01Z')
  assert.ok(counter.take('k', 1))
})

test('new devices are capped per IP', () => {
  const lock = new Lock(config({ newDevicesPerIp: 2 }))
  assert.ok(lock.register('9.9.9.9').ok)
  assert.ok(lock.register('9.9.9.9').ok)
  const third = lock.register('9.9.9.9')
  assert.equal(!third.ok && third.status, 429)
  assert.ok(lock.register('8.8.8.8').ok)
})

test('devices survive a restart, and the file holds no secret', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'lock-')), 'devices.json')
  const creds = new Lock(config({ file })).register('1.1.1.1')
  assert.ok(creds.ok)
  assert.ok(!readFileSync(file, 'utf8').includes(creds.creds.secret))
  const restarted = new Lock(config({ file }))
  assert.ok(restarted.admit('POST /ask', auth(creds.creds)).ok)
})

test('a missing or broken device file starts empty instead of crashing', () => {
  const store = new DeviceStore(join(tmpdir(), 'does-not-exist', 'devices.json'))
  assert.equal(store.check('a', 'b'), false)
})

test('CORS allows only the listed origins', () => {
  const lock = new Lock(config({ origins: ['http://localhost:5173'] }))
  assert.equal(lock.corsHeaders('http://localhost:5173')['Access-Control-Allow-Origin'], 'http://localhost:5173')
  assert.equal(lock.corsHeaders('https://evil.example')['Access-Control-Allow-Origin'], undefined)
  assert.equal(lock.corsHeaders(undefined)['Access-Control-Allow-Origin'], undefined)
  assert.match(lock.corsHeaders('http://localhost:5173')['Access-Control-Allow-Headers']!, /Authorization/)
})

test('CORS also allows a page served by this same host on another port', () => {
  const lock = new Lock(config({ origins: ['http://localhost:5173'] }))
  const allow = (origin: string, host: string) => lock.corsHeaders(origin, host)['Access-Control-Allow-Origin']
  assert.equal(allow('http://192.168.1.20:5173', '192.168.1.20:8787'), 'http://192.168.1.20:5173')
  assert.equal(allow('http://localhost:5180', 'localhost:8790'), 'http://localhost:5180')
  assert.equal(allow('http://[::1]:5173', '[::1]:8787'), 'http://[::1]:5173')
  // Another machine, a scheme that is not a web page, an opaque origin: none get in.
  assert.equal(allow('http://192.168.1.21:5173', '192.168.1.20:8787'), undefined)
  assert.equal(allow('file://192.168.1.20', '192.168.1.20:8787'), undefined)
  assert.equal(allow('null', '192.168.1.20:8787'), undefined)
  assert.equal(lock.corsHeaders('http://192.168.1.20:5173')['Access-Control-Allow-Origin'], undefined)
})

test('parseAuth accepts only the Device scheme', () => {
  assert.deepEqual(parseAuth('Device abc.def'), { id: 'abc', secret: 'def' })
  assert.equal(parseAuth('Device abc'), null)
  assert.equal(parseAuth('Device a.b.c'), null)
  assert.equal(parseAuth('Bearer abc.def'), null)
})

test('lockConfig reads env and falls back to defaults on bad values', () => {
  const c = lockConfig({ ALLOWED_ORIGINS: ' http://a:1 , http://b:2 ', DAILY_CAP_GENERATE: '5', DAILY_CAP_ASK: 'lots', DAILY_CAP_STT: '-1' })
  assert.deepEqual(c.origins, ['http://a:1', 'http://b:2'])
  assert.equal(c.caps.generate, 5)
  assert.equal(c.caps.ask, DEFAULTS.caps.ask)
  assert.equal(c.caps.stt, DEFAULTS.caps.stt)
  assert.deepEqual(lockConfig({}).origins, DEFAULTS.origins)
})

test("Host check: a .local name passes, so the glasses keep working when the Mac changes network", () => {
  const lock = new Lock(config())
  for (const ok of ['MacBook-Air-4.local:8787', 'macbook-air-4.local'])
    assert.ok(lock.hostAllowed(ok).ok, ok)
  // A public domain that merely contains the name is still refused.
  for (const bad of ['macbook-air-4.local.evil.example', 'evil-local.example', 'local'])
    assert.equal(lock.hostAllowed(bad).ok, false, bad)
  assert.equal(lock.corsHeaders('http://macbook-air-4.local:5173', 'MacBook-Air-4.local:8787')['Access-Control-Allow-Origin'], 'http://macbook-air-4.local:5173')
})

test('Host check: localhost and IP addresses pass, other names are refused (DNS rebinding)', () => {
  const lock = new Lock(config({ hosts: ['abc.ngrok.app'] }))
  for (const ok of ['localhost:8787', '127.0.0.1:8787', '192.168.1.20:8787', '[::1]:8787', 'LOCALHOST', 'abc.ngrok.app'])
    assert.ok(lock.hostAllowed(ok).ok, ok)
  for (const bad of ['evil.example:8787', 'localhost.evil.example', undefined, '']) {
    const gate = lock.hostAllowed(bad)
    assert.equal(!gate.ok && gate.status, 403, String(bad))
  }
})

test('admit hands the authenticated device id to the route', () => {
  const lock = new Lock(config())
  const creds = registered(lock)
  assert.deepEqual(lock.admit('POST /call', auth(creds)), { ok: true, device: creds.id })
})

test('Telegram pairing is metered with connector calls', () => {
  const lock = new Lock(config({ caps: { generate: 9, ask: 9, stt: 9, call: 1 } }))
  const creds = registered(lock)
  assert.ok(lock.admit('POST /telegram/pair', auth(creds)).ok)
  const over = lock.admit('POST /call', auth(creds))
  assert.equal(!over.ok && over.status, 429)
})
