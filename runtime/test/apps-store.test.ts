// AppsStore: the in-memory list and its ordered writes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, validateSpec, type AppSpec } from '@appmaker/shared'
import { AppsStore } from '../src/host/apps.ts'
import { MAX_SAVED, STORE_KEY, type KeyValue } from '../src/store.ts'

const spec: AppSpec = (() => {
  const r = validateSpec(EXAMPLES['push-ups'])
  if (!r.ok) throw new Error('example is invalid')
  return r.spec
})()
const setup = () => {
  const data: Record<string, string> = {}
  const reports: string[] = []
  const kv: KeyValue = { get: async k => data[k] ?? '', set: async (k, v) => void (data[k] = v) }
  let t = 100
  const store = new AppsStore(kv, [], (text, error) => reports.push(`${error ? 'E ' : ''}${text}`), () => t++)
  const stored = () => (JSON.parse(data[STORE_KEY] ?? '[]') as { id: string; state: Record<string, unknown> }[])
  return { store, stored, reports }
}

test('keep adds an app and writes it', async () => {
  const { store, stored } = setup()
  const saved = store.keep(spec)
  await store.flush()
  assert.equal(store.list().length, 1)
  assert.equal(store.find(saved.id)?.spec.name, spec.name)
  assert.equal(stored().length, 1)
})

test('keep with state stores that state', async () => {
  const { store, stored } = setup()
  const key = Object.keys(spec.state)[0]!
  const saved = store.keep(spec, { ...spec.state, [key]: 'changed' } as AppSpec['state'])
  await store.flush()
  assert.equal(stored().find(a => a.id === saved.id)?.state[key], 'changed')
})

test('recent lists the most recently opened first, and open marks an app opened', () => {
  const { store } = setup()
  const a = store.keep(spec)
  const b = store.keep(spec)
  assert.equal(store.recent()[0]!.id, b.id)
  store.open(a.id)
  assert.equal(store.recent()[0]!.id, a.id)
  assert.equal(store.open('nope'), undefined)
})

test('saveState keeps the state of one app', async () => {
  const { store, stored } = setup()
  const a = store.keep(spec)
  const key = Object.keys(spec.state)[0]!
  store.saveState(a.id, { ...spec.state, [key]: 'x' } as AppSpec['state'])
  await store.flush()
  assert.equal(stored()[0]!.state[key], 'x')
})

test('remove deletes an app', async () => {
  const { store, stored } = setup()
  const a = store.keep(spec)
  store.remove(a.id)
  await store.flush()
  assert.equal(store.list().length, 0)
  assert.equal(stored().length, 0)
})

test('replace gives the changed app a name that is unique among the others', () => {
  const { store } = setup()
  const a = store.keep(spec)
  const b = store.keep(spec)
  const changed = store.replace(b, { ...spec, name: a.spec.name }, b.state)
  assert.notEqual(changed.spec.name, a.spec.name)
  assert.equal(store.find(b.id)?.spec.name, changed.spec.name)
})

test('a full list drops the app opened longest ago and says so on the phone', () => {
  const { store, reports } = setup()
  for (let i = 0; i < MAX_SAVED + 1; i++) store.keep(spec)
  assert.equal(store.list().length, MAX_SAVED)
  assert.equal(reports.length, 1)
  assert.match(reports[0]!, /^E Saved apps are full/)
})

test('a failing write is reported and the next write still goes out', async () => {
  const data: Record<string, string> = {}
  const reports: string[] = []
  let fail = true
  const kv: KeyValue = {
    get: async () => '',
    set: async (k, v) => {
      if (fail) throw new Error('disk')
      data[k] = v
    },
  }
  const store = new AppsStore(kv, [], t => reports.push(t))
  store.keep(spec)
  await store.flush()
  assert.match(reports[0]!, /Saving apps failed: disk/)
  fail = false
  store.keep(spec)
  await store.flush()
  assert.equal(JSON.parse(data[STORE_KEY]!).length, 2)
})
