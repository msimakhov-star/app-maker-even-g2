import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStorage, type BridgeStorage, type PageStorage } from '../src/host/storage.ts'

function fakes(bridgeAnswer: boolean | Error = true) {
  const log: string[] = []
  const pageData = new Map<string, string>()
  const bridgeData = new Map<string, string>()
  const page: PageStorage = {
    getItem: k => pageData.get(k) ?? null,
    setItem: (k, v) => {
      log.push('page')
      pageData.set(k, v)
    },
  }
  const bridge: BridgeStorage = {
    getLocalStorage: async k => bridgeData.get(k) ?? '',
    setLocalStorage: async (k, v) => {
      log.push('bridge')
      if (bridgeAnswer instanceof Error) throw bridgeAnswer
      if (bridgeAnswer) bridgeData.set(k, v)
      return bridgeAnswer
    },
  }
  return { log, pageData, bridgeData, page, bridge }
}

test('the page copy is written synchronously, before the bridge is even asked', async () => {
  const f = fakes()
  const pending = createStorage(f.bridge, f.page).set('k', 'v')
  assert.deepEqual(f.log, ['page', 'bridge'])
  assert.equal(f.pageData.get('k'), 'v')
  assert.equal(await pending, true)
})

test('a refused bridge write is reported and the page copy stays', async () => {
  const f = fakes(false)
  const errors: string[] = []
  const stored = await createStorage(f.bridge, f.page, m => errors.push(m)).set('k', 'new')
  assert.equal(errors.length, 1)
  assert.equal(f.pageData.get('k'), 'new')
  assert.equal(stored, true)
})

test('a throwing bridge write is reported with its message', async () => {
  const f = fakes(new Error('no bridge'))
  const errors: string[] = []
  await createStorage(f.bridge, f.page, m => errors.push(m)).set('k', 'v')
  assert.deepEqual(errors, ['Bridge storage failed: no bridge'])
})

test('nothing stored anywhere reports false', async () => {
  const f = fakes(false)
  assert.equal(await createStorage(f.bridge, null).set('k', 'v'), false)
})

test('reads prefer the page copy, so a stale bridge copy never wins', async () => {
  const f = fakes()
  f.pageData.set('k', 'new')
  f.bridgeData.set('k', 'old')
  assert.equal(await createStorage(f.bridge, f.page).get('k'), 'new')
})

test('reads fall back to the bridge copy, and to an empty string', async () => {
  const f = fakes()
  f.bridgeData.set('k', 'from bridge')
  const kv = createStorage(f.bridge, f.page)
  assert.equal(await kv.get('k'), 'from bridge')
  assert.equal(await kv.get('missing'), '')
})
