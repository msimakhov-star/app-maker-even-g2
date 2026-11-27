import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, request, serverUrl } from '../src/api.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function failsWith(p: Promise<unknown>, message: string | RegExp, status: number) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ApiError)
    if (typeof message === 'string') assert.equal(e.message, message)
    else assert.match(e.message, message)
    assert.equal(e.status, status)
    return true
  })
}

test('a good reply is returned as parsed JSON', async () => {
  assert.deepEqual(await request('Asking', async () => json({ text: 'hi' }), 1000), { text: 'hi' })
})

test("the server's own reason is the message: { error } and the first of { errors }", async () => {
  await failsWith(request('Asking', async () => json({ error: 'Daily limit reached' }, 429), 1000), 'Daily limit reached', 429)
  await failsWith(
    request('Making the app', async () => json({ errors: ['pages.main: too many containers', 'x'] }, 422), 1000),
    'Making the app failed: pages.main: too many containers',
    422,
  )
})

test('a non-JSON error page falls back to the label and status', async () => {
  await failsWith(request('Speech to text', async () => new Response('<html>Bad gateway</html>', { status: 502 }), 1000), 'Speech to text failed (502)', 502)
})

test('a call that hangs times out with a clear message', async () => {
  const hang = (signal: AbortSignal) =>
    new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  await failsWith(request('Making the app', hang, 30), 'The server took too long to answer', 0)
})

test('no network is a clear message, not a TypeError', async () => {
  await failsWith(request('Asking', async () => { throw new TypeError('fetch failed') }, 1000), 'Cannot reach the server', 0)
})

test('the server is VITE_SERVER_URL, else the host that served the page, else localhost', () => {
  const page = (hostname: string, protocol = 'http:') => ({ protocol, hostname })
  assert.equal(serverUrl({ VITE_SERVER_URL: 'https://api.example' }, page('192.168.1.20')), 'https://api.example')
  // A laptop that moved network: the page's new address is the server's new address.
  assert.equal(serverUrl({}, page('192.168.1.20')), 'http://192.168.1.20:8787')
  assert.equal(serverUrl({}, page('172.20.10.2')), 'http://172.20.10.2:8787')
  assert.equal(serverUrl({ VITE_SERVER_PORT: '8790' }, page('localhost')), 'http://localhost:8790')
  assert.equal(serverUrl({}, page('[::1]')), 'http://[::1]:8787')
  // No web page (node:test, a packaged file:// app): the old default.
  assert.equal(serverUrl(undefined, undefined), 'http://localhost:8787')
  assert.equal(serverUrl({}, page('', 'file:')), 'http://localhost:8787')
})
