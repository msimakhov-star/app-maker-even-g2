// Saved apps: storage round trip, state migration, names, the size cap and ordering.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, LIMITS, TICKED, validateSpec, type AppSpec } from '@appmaker/shared'
import {
  MAX_SAVED,
  STORE_KEY,
  addApp,
  byRecent,
  loadApps,
  migrateState,
  removeApp,
  replaceSpec,
  saveApps,
  touch,
  uniqueName,
  type KeyValue,
  type SavedApp,
} from '../src/store.ts'

const memory = (initial: Record<string, string> = {}): KeyValue & { data: Record<string, string> } => {
  const data = { ...initial }
  return { data, get: async k => data[k] ?? '', set: async (k, v) => void (data[k] = v) }
}

const spec = (key: keyof typeof EXAMPLES = 'shopping-list'): AppSpec => {
  const r = validateSpec(EXAMPLES[key])
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return r.spec
}
const named = (name: string): AppSpec => ({ ...spec(), name })

test('loading from empty or garbage storage gives no apps', async () => {
  assert.deepEqual(await loadApps(memory()), [])
  assert.deepEqual(await loadApps(memory({ [STORE_KEY]: '{not json' })), [])
  assert.deepEqual(await loadApps(memory({ [STORE_KEY]: '{"a":1}' })), [])
  assert.deepEqual(await loadApps(memory({ [STORE_KEY]: '[null, 5, {"id": 3}]' })), [])
})

test('a round trip keeps the apps and their contents', async () => {
  const kv = memory()
  const { apps, app } = addApp([], spec(), 100)
  const filled = touch(apps, app.id, { ...app.state, items: ['milk', `${TICKED}eggs`] }, 200)
  await saveApps(kv, filled)
  const back = await loadApps(kv)
  assert.equal(back.length, 1)
  assert.deepEqual(back[0]!.state.items, ['milk', `${TICKED}eggs`])
  assert.equal(back[0]!.id, app.id)
  assert.equal(back[0]!.openedAt, 200)
})

test('an invalid spec is dropped on load, the rest stay', async () => {
  const good = addApp([], spec(), 1).app
  const bad = { ...good, id: 'bad', spec: { ...good.spec, version: 1 } }
  const kv = memory({ [STORE_KEY]: JSON.stringify([bad, good]) })
  const back = await loadApps(kv)
  assert.deepEqual(back.map(a => a.id), [good.id])
})

test('a damaged state falls back to the defaults', async () => {
  const good = addApp([], spec(), 1).app
  const damaged = { ...good, state: { items: 'not a list', heard: 7 } }
  const back = await loadApps(memory({ [STORE_KEY]: JSON.stringify([damaged]) }))
  assert.deepEqual(back[0]!.state, good.spec.state)
  const noState = { ...good, state: null }
  assert.deepEqual((await loadApps(memory({ [STORE_KEY]: JSON.stringify([noState]) })))[0]!.state, good.spec.state)
})

test('migrateState keeps same-kind values and resets changed kinds', () => {
  const s: AppSpec = { ...spec(), state: { n: 0, label: 'a', flag: false, items: [], gone: 1 } }
  const out = migrateState({ n: 5, label: 7, flag: true, items: ['x'], extra: 'zzz' }, s)
  assert.deepEqual(out, { n: 5, label: 'a', flag: true, items: ['x'], gone: 1 })
})

test('migrateState after a change: a value still at its old start takes the new start', () => {
  // The wearer drank 3 glasses and never touched the goal or the list; the change set a new goal and list.
  const s: AppSpec = { ...spec(), state: { goal: 10, glasses: 1, items: ['tea'] } }
  const out = migrateState({ goal: 8, glasses: 3, items: [] }, s, { goal: 8, glasses: 0, items: [] })
  assert.deepEqual(out, { goal: 10, glasses: 3, items: ['tea'] })
})

test('migrateState resets a list to a string and a string to a list', () => {
  const s: AppSpec = { ...spec(), state: { a: 'text', b: [] } }
  assert.deepEqual(migrateState({ a: ['x'], b: 'y' }, s), { a: 'text', b: [] })
})

test('migrateState clips lists and does not share arrays with the spec', () => {
  const s: AppSpec = { ...spec(), state: { items: [] } }
  const long = Array.from({ length: 30 }, () => 'x'.repeat(100))
  const out = migrateState({ items: long }, s)
  const items = out.items as string[]
  assert.equal(items.length, LIMITS.listItems)
  assert.equal(items[0]!.length, LIMITS.listStateItemChars + TICKED.length)
  const s2: AppSpec = { ...spec(), state: { items: ['seed'] } }
  const fresh = migrateState({}, s2)
  ;(fresh.items as string[]).push('more')
  assert.deepEqual(s2.state.items, ['seed'])
})

test('uniqueName', () => {
  assert.equal(uniqueName('Gym', []), 'Gym')
  assert.equal(uniqueName('Gym', ['Gym']), 'Gym 2')
  assert.equal(uniqueName('Gym', ['Gym', 'Gym 2']), 'Gym 3')
  const long = 'a'.repeat(LIMITS.appNameChars)
  const out = uniqueName(long, [long])
  assert.equal(out.length, LIMITS.appNameChars)
  assert.equal(out, `${'a'.repeat(LIMITS.appNameChars - 2)} 2`)
})

test('addApp makes the name unique and never mutates the input spec', () => {
  const input = named('Gym')
  const frozen = structuredClone(input)
  const first = addApp([], input, 1)
  const second = addApp(first.apps, input, 2)
  assert.equal(second.app.spec.name, 'Gym 2')
  assert.deepEqual(input, frozen)
  assert.notEqual(second.app.id, first.app.id)
  assert.deepEqual(second.app.state, input.state)
  assert.notEqual(second.app.state, input.state)
})

test('addApp drops the least recently opened app at MAX_SAVED + 1', () => {
  let apps: SavedApp[] = []
  for (let i = 0; i < MAX_SAVED; i++) apps = addApp(apps, named(`App ${i}`), 100 + i).apps
  assert.equal(apps.length, MAX_SAVED)
  // Opening the oldest makes the second oldest the one to go.
  apps = touch(apps, apps[0]!.id, apps[0]!.state, 5000)
  const r = addApp(apps, named('New'), 6000)
  assert.equal(r.apps.length, MAX_SAVED)
  assert.equal(r.dropped?.spec.name, 'App 1')
  assert.ok(r.apps.some(a => a.id === r.app.id))
  assert.equal(addApp(r.apps.slice(1), named('Y'), 7000).dropped, undefined)
})

test('replaceSpec keeps the id and saved time and migrates the state', () => {
  const { app } = addApp([], spec(), 10)
  const changed: AppSpec = { ...app.spec, state: { items: [], extra: 'new' } }
  const out = replaceSpec(app, changed, { items: ['milk'], heard: 'old' })
  assert.equal(out.id, app.id)
  assert.equal(out.savedAt, 10)
  assert.deepEqual(out.state, { items: ['milk'], extra: 'new' })
  assert.equal(out.spec, changed)
})

test('replaceSpec takes a changed start value the wearer never touched', () => {
  const { app } = addApp([], { ...spec(), state: { ...spec().state, goal: 8 } }, 10)
  const changed: AppSpec = { ...app.spec, state: { ...app.spec.state, goal: 10 } }
  assert.equal(replaceSpec(app, changed, { ...app.spec.state, goal: 8 }).state.goal, 10)
  // A goal the wearer set themselves stays.
  assert.equal(replaceSpec(app, changed, { ...app.spec.state, goal: 12 }).state.goal, 12)
})

test('touch sets state and openedAt for one app only', () => {
  const a = addApp([], named('A'), 1)
  const b = addApp(a.apps, named('B'), 2)
  const out = touch(b.apps, a.app.id, { items: ['x'] }, 99)
  assert.deepEqual(out[0]!.state, { items: ['x'] })
  assert.equal(out[0]!.openedAt, 99)
  assert.equal(out[1]!.openedAt, 2)
  assert.equal(b.apps[0]!.openedAt, 1)
})

test('removeApp and byRecent', () => {
  const a = addApp([], named('A'), 1)
  const b = addApp(a.apps, named('B'), 3)
  const c = addApp(b.apps, named('C'), 2)
  assert.deepEqual(byRecent(c.apps).map(x => x.spec.name), ['B', 'C', 'A'])
  assert.deepEqual(c.apps.map(x => x.spec.name), ['A', 'B', 'C'])
  assert.deepEqual(removeApp(c.apps, b.app.id).map(x => x.spec.name), ['A', 'C'])
})

test('saving works on a plain http page, where crypto.randomUUID is missing', () => {
  // The glasses load the page from the laptop's network address over http: not a secure context.
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(crypto), 'randomUUID')!
  Object.defineProperty(Object.getPrototypeOf(crypto), 'randomUUID', { value: undefined, configurable: true })
  try {
    const { app } = addApp([], spec(), 100)
    const { app: other } = addApp([app], spec(), 101)
    assert.match(app.id, /^[0-9a-f]{32}$/)
    assert.notEqual(app.id, other.id)
  } finally {
    Object.defineProperty(Object.getPrototypeOf(crypto), 'randomUUID', desc)
  }
})
