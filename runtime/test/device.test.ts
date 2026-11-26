import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authHeader, DeviceIdentity, parseCreds, STORAGE_KEY, type Creds, type KeyValue } from '../src/device.ts'

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial }
  const kv: KeyValue = {
    get: async k => data[k] ?? '',
    set: async (k, v) => {
      data[k] = v
      return true
    },
  }
  return { kv, data }
}

function server() {
  let n = 0
  const issued: Creds[] = []
  return {
    issued,
    register: async () => {
      const c = { id: `id${++n}`, secret: `secret${n}` }
      issued.push(c)
      return c
    },
  }
}

test('first call registers and saves; later calls reuse it', async () => {
  const { kv, data } = memory()
  const s = server()
  const identity = new DeviceIdentity(async () => kv, s.register)
  const a = await identity.get()
  const b = await identity.get()
  assert.deepEqual(a, { id: 'id1', secret: 'secret1' })
  assert.equal(b, a)
  assert.equal(s.issued.length, 1)
  assert.deepEqual(JSON.parse(data[STORAGE_KEY]!), a)
})

test('a new launch reads the saved identity instead of registering', async () => {
  const { kv } = memory({ [STORAGE_KEY]: JSON.stringify({ id: 'saved', secret: 'abc' }) })
  const s = server()
  const identity = new DeviceIdentity(async () => kv, s.register)
  assert.deepEqual(await identity.get(), { id: 'saved', secret: 'abc' })
  assert.equal(s.issued.length, 0)
})

test('calls made at the same time share one registration', async () => {
  const { kv } = memory()
  const s = server()
  const identity = new DeviceIdentity(async () => kv, s.register)
  const all = await Promise.all([identity.get(), identity.get(), identity.get()])
  assert.equal(s.issued.length, 1)
  assert.ok(all.every(c => c.id === 'id1'))
})

test('renew registers again once, even when several calls got 401 together', async () => {
  const { kv, data } = memory()
  const s = server()
  const identity = new DeviceIdentity(async () => kv, s.register)
  const stale = await identity.get()
  const renewed = await Promise.all([identity.renew(stale), identity.renew(stale)])
  assert.equal(s.issued.length, 2)
  assert.deepEqual(renewed[0], { id: 'id2', secret: 'secret2' })
  assert.deepEqual(renewed[1], renewed[0])
  assert.deepEqual(JSON.parse(data[STORAGE_KEY]!), renewed[0])
})

test('garbage in storage is ignored and replaced', async () => {
  const { kv } = memory({ [STORAGE_KEY]: '{"id":"has space","secret":"x"}' })
  const s = server()
  assert.deepEqual(await new DeviceIdentity(async () => kv, s.register).get(), { id: 'id1', secret: 'secret1' })
})

test('broken or hanging storage does not stop the app', async () => {
  const s = server()
  const broken = new DeviceIdentity(async () => { throw new Error('no bridge') }, s.register)
  assert.equal((await broken.get()).id, 'id1')
  const hanging: KeyValue = { get: () => new Promise(() => {}), set: () => new Promise(() => {}) }
  const slow = new DeviceIdentity(async () => hanging, s.register)
  assert.equal((await slow.get()).id, 'id2') // after the storage timeout
})

test('a failed registration is retried on the next call', async () => {
  const { kv } = memory()
  let fail = true
  const identity = new DeviceIdentity(async () => kv, async () => {
    if (fail) throw new Error('server down')
    return { id: 'ok', secret: 'ok' }
  })
  await assert.rejects(identity.get(), /server down/)
  fail = false
  assert.equal((await identity.get()).id, 'ok')
})

test('parseCreds and authHeader', () => {
  assert.deepEqual(parseCreds('{"id":"a_b-1","secret":"Zz9"}'), { id: 'a_b-1', secret: 'Zz9' })
  assert.deepEqual(parseCreds({ id: 'a', secret: 'b' }), { id: 'a', secret: 'b' })
  for (const bad of ['', 'not json', '{}', '{"id":"a.b","secret":"c"}', null, 42]) assert.equal(parseCreds(bad), null, String(bad))
  assert.equal(authHeader({ id: 'a', secret: 'b' }), 'Device a.b')
})
