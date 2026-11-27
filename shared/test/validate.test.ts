import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fill, validateSpec, type Action, type AppSpec, type Page } from '../src/index.ts'

const examplesDir = join(import.meta.dirname, '..', 'examples')
const load = (file: string) => JSON.parse(readFileSync(join(examplesDir, file), 'utf8')) as AppSpec
const clone = <T>(v: T): T => structuredClone(v)

const errorsOf = (spec: unknown) => {
  const r = validateSpec(spec)
  assert.equal(r.ok, false, 'expected the spec to be rejected')
  return r.ok ? [] : r.errors
}
const assertError = (spec: unknown, fragment: string) => {
  const errors = errorsOf(spec)
  assert.ok(errors.some(e => e.includes(fragment)), `expected an error containing "${fragment}", got:\n${errors.join('\n')}`)
}

const exampleFiles = readdirSync(examplesDir).filter(f => f.endsWith('.json'))

for (const file of exampleFiles) {
  test(`example ${file} is valid`, () => {
    const r = validateSpec(load(file))
    assert.deepEqual(r.ok ? [] : r.errors, [])
  })
}

// A bare result line (for example after a failed send) must not be all the wearer sees.
// The same shape the generation prompt names: a call with confirm. Top-level gesture and menu actions only;
// no example nests calls deeper.
const sendsWithConfirm = (p: Page) =>
  ([...Object.values(p.on ?? {}).flat(), ...(p.menu ?? []).flatMap(m => m.do)] as Action[]).some(a => a.do === 'call' && a.confirm)

for (const file of exampleFiles) {
  const spec = load(file)
  const sendPages = Object.entries(spec.pages).filter(([, p]) => sendsWithConfirm(p))
  if (!sendPages.length) continue
  test(`example ${file} keeps a gesture hint line next to its send status`, () => {
    for (const [name, p] of sendPages) {
      assert.ok(p.containers.some(c => c.type === 'text' && /Tap|Swipe|Menu/.test(c.text ?? '')), `page ${name} has a send but no hint text`)
    }
  })
}

const base = () => clone(load('push-ups.json'))

test('rejects non-objects', () => assertError('hello', 'must be a JSON object'))

test('rejects a long app name', () => {
  const s = base()
  s.name = 'A name far too long for the glasses'
  assertError(s, 'name: max 20 chars')
})

test('rejects a start page that does not exist', () => {
  const s = base()
  s.start = 'nope'
  assertError(s, 'start: must name one of the pages')
})

test('rejects more than 8 containers on a page', () => {
  const s = base()
  s.pages.main!.containers = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, type: 'text' as const, text: 'x' }))
  assertError(s, 'max 8 per page')
})

test('rejects container ids over 16 chars and duplicates', () => {
  const s = base()
  s.pages.main!.containers[0]!.id = 'a-very-long-container-id'
  assertError(s, 'max 16 chars')
  const d = base()
  d.pages.main!.containers[1]!.id = 'title'
  assertError(d, 'duplicate id')
})

test('rejects lists over 20 items or items over 64 chars', () => {
  const s = base()
  s.pages.main!.containers.push({ id: 'l', type: 'list', items: Array.from({ length: 21 }, (_, i) => `item ${i}`) })
  assertError(s, 'max 20 items')
  const t = base()
  t.pages.main!.containers.push({ id: 'l', type: 'list', items: ['x'.repeat(65)] })
  assertError(t, 'max 64 chars')
})

test('rejects two input containers on one page', () => {
  const s = base()
  s.pages.main!.containers[0]!.input = true
  assertError(s, 'only one container per page')
})

test('rejects {refs} to unknown state keys', () => {
  const s = base()
  s.pages.main!.containers[0] = { id: 'title', type: 'text', text: 'Hi {nobody}' }
  assertError(s, '{nobody} is not a state key')
})

test('rejects add on a non-number key and unknown gestures', () => {
  const s = base()
  s.pages.main!.on = { tap: [{ do: 'add', key: 'status', by: 1 }] }
  assertError(s, 'add needs a number state key')
  const g = base() as unknown as { pages: { main: { on: Record<string, unknown> } } }
  g.pages.main.on = { double_tap: [] }
  assertError(g, 'unknown gesture')
})

test('rejects writing connectors without confirm', () => {
  const s = base()
  const action = s.pages.main!.menu![0]!.do[0]!
  if (action.do === 'call') delete action.confirm
  assertError(s, 'confirm must be true')
})

test('rejects menu labels over 32 UTF-8 bytes', () => {
  const s = base()
  s.pages.main!.menu![0]!.label = 'Сохранить в Notion сейчас' // Cyrillic is 2 bytes per letter
  assertError(s, 'max 32 UTF-8 bytes')
})

test('rejects layouts that leave the screen', () => {
  const s = base()
  Object.assign(s.pages.main!.containers[0]!, { x: 500, y: 0, w: 100, h: 50 })
  assertError(s, 'must fit inside 576x288')
})

test('fill replaces known refs and keeps unknown ones', () => {
  assert.equal(fill('Count: {count} {other}', { count: 3 }), 'Count: 3 {other}')
})
