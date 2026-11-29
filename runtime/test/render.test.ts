// Rendering of lists bound to state, and the device limits that rendering must never break.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, LIMITS, TICKED, UNTICKED, validateSpec, type AppSpec, type ListContainer, type Page } from '@appmaker/shared'
import { newSession, runActions } from '../src/engine.ts'
import { effectiveHostMenu, fitToBudget, isPlaceholder, renderPage, textOnlyChanges } from '../src/render.ts'

const shopping = (): Page => {
  const r = validateSpec(EXAMPLES['shopping-list'])
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return (r.spec as AppSpec).pages.main!
}
const listOf = (p: Page) => p.containers.find((c): c is ListContainer => c.type === 'list')!

/** Every character the glasses will be asked to draw for one page. */
const totalChars = (r: ReturnType<typeof renderPage>) =>
  r.textObject.reduce((n, t) => n + (t.content?.length ?? 0), 0) +
  r.listObject.reduce((n, l) => n + (l.itemContainer?.itemName ?? []).reduce((m, it) => m + it.length, 0), 0)

test('a list row is narrower than its box by the padding on both sides, so the border is not clipped', () => {
  const page: Page = {
    containers: [
      { id: 'auto', type: 'list', items: ['a', 'b'] }, // no layout: stacked full width
      { id: 'right', type: 'list', items: ['a'], x: 100, y: 100, w: 476, h: 100 },
      { id: 'tiny', type: 'list', items: ['a'], x: 0, y: 200, w: 6, h: 80 },
      { id: 'note', type: 'text', text: 'hi', x: 0, y: 280, w: 576, h: 8 },
    ],
  }
  const byName = (r: ReturnType<typeof renderPage>) => Object.fromEntries(r.listObject.map(l => [l.containerName, l]))
  const r = byName(renderPage(page, {}, []))
  assert.equal(r.auto!.width, 576) // the box itself is not narrowed
  assert.equal(r.auto!.itemContainer!.itemWidth, 568)
  assert.equal(r.right!.itemContainer!.itemWidth, 468)
  assert.equal(r.tiny!.itemContainer!.itemWidth, 1) // never zero or negative
  assert.equal(byName(renderPage(page, {}, [], { padding: 0 })).auto!.itemContainer!.itemWidth, 576)
})

test('a bound list shows the state, with tick boxes', () => {
  const r = renderPage(shopping(), { items: ['milk', `${TICKED}eggs`], heard: '' })
  assert.deepEqual(r.listObject[0]!.itemContainer!.itemName, [`${UNTICKED}milk`, `${TICKED}eggs`])
  assert.equal(r.listObject[0]!.itemContainer!.itemCount, 2)
  assert.equal(r.textObject[0]!.content, 'SHOPPING: 1 left   Menu: tap, then hold')
})

test('an empty bound list shows its placeholder line, and asks to ignore selecting it', () => {
  const page = shopping()
  const r = renderPage(page, { items: [], heard: '' })
  assert.deepEqual(r.listObject[0]!.itemContainer!.itemName, ['Nothing yet. Pick "Add by voice" in the menu'])
  assert.equal(isPlaceholder(listOf(page), { items: [] }), true)
  assert.equal(isPlaceholder(listOf(page), { items: ['a'] }), false)
})

test('the placeholder defaults to (empty)', () => {
  const page: Page = { containers: [{ id: 'l', type: 'list', itemsFrom: 'items' }] }
  const r = renderPage(page, { items: [] })
  assert.deepEqual(r.listObject[0]!.itemContainer!.itemName, ['(empty)'])
})

test('a fixed list is never a placeholder', () => {
  assert.equal(isPlaceholder({ id: 'l', type: 'list', items: ['a'] }, {}), false)
})

test('a list without ticks shows items as stored', () => {
  const page: Page = { containers: [{ id: 'l', type: 'list', itemsFrom: 'items' }] }
  const r = renderPage(page, { items: ['a', 'b'] })
  assert.deepEqual(r.listObject[0]!.itemContainer!.itemName, ['a', 'b'])
})

test('DEVICE LIMIT: a full 20-item list of long items stays within the page and item limits', () => {
  const longItems = Array.from({ length: LIMITS.listItems }, (_, i) => `${TICKED}${String(i).padStart(2, '0')} ${'w'.repeat(LIMITS.listStateItemChars - 3)}`)
  const r = renderPage(shopping(), { items: longItems, heard: '' })
  const names = r.listObject[0]!.itemContainer!.itemName!
  assert.equal(names.length, LIMITS.listItems)
  for (const n of names) assert.ok(n.length <= LIMITS.listItemChars, `item too long: ${n.length}`)
  assert.ok(totalChars(r) <= LIMITS.pageChars, `page has ${totalChars(r)} chars`)
  // Every item still has something to read.
  for (const n of names) assert.ok(n.length >= 1)
})

test('DEVICE LIMIT: a full list unticked (tick boxes added at draw time) fits too', () => {
  const longItems = Array.from({ length: LIMITS.listItems }, () => 'x'.repeat(LIMITS.listStateItemChars))
  const r = renderPage(shopping(), { items: longItems, heard: '' })
  for (const n of r.listObject[0]!.itemContainer!.itemName!) assert.ok(n.length <= LIMITS.listItemChars)
  assert.ok(totalChars(r) <= LIMITS.pageChars)
})

test('short items are not clipped when they fit', () => {
  const items = Array.from({ length: LIMITS.listItems }, (_, i) => `item ${i}`)
  const r = renderPage(shopping(), { items, heard: '' })
  assert.deepEqual(r.listObject[0]!.itemContainer!.itemName, items.map(i => UNTICKED + i))
})

// ---- text-only redraw ----------------------------------------------------------

test('textOnlyChanges: only text changed gives the changed containers', () => {
  const r = validateSpec(EXAMPLES['rest-timer'])
  if (!r.ok) throw new Error('bad example')
  const page = r.spec.pages.main!
  // The timer as text (no ring), to see the text change itself.
  const big = { numbers: true, countdown: false, timerRing: false }
  const a = renderPage(page, { left: 30, sets: 0 }, [], { big })
  const b = renderPage(page, { left: 29, sets: 0 }, [], { big })
  const changes = textOnlyChanges(a, b)!
  assert.deepEqual(changes.map(t => t.content), ['0:29'])
  assert.deepEqual(textOnlyChanges(a, renderPage(page, { left: 30, sets: 0 }, [], { big })), [])
})

test('textOnlyChanges: a changed list means a rebuild', () => {
  const page = shopping()
  const a = renderPage(page, { items: ['a'], heard: '' })
  const b = renderPage(page, { items: ['a', 'b'], heard: '' })
  assert.equal(textOnlyChanges(a, b), null)
})

test('textOnlyChanges: a ticked item changes the list, so it rebuilds', () => {
  const page = shopping()
  const a = renderPage(page, { items: ['a'], heard: '' })
  const b = renderPage(page, { items: [`${TICKED}a`], heard: '' })
  assert.equal(textOnlyChanges(a, b), null)
})

const labelsOf = (r: ReturnType<typeof renderPage>) => r.menuObject?.menuItems?.map(m => m.itemName)
const withMenu = (n: number): Page => ({
  containers: [{ id: 't', type: 'text', text: 'x' }],
  menu: Array.from({ length: n }, (_, i) => ({ label: `Item ${i + 1}`, do: [] })),
})

test('host menu items come after the app items, with continuing ids', () => {
  const r = renderPage(withMenu(2), {}, ['Keep this app', 'Change by voice'])
  assert.deepEqual(labelsOf(r), ['Item 1', 'Item 2', 'Keep this app', 'Change by voice'])
  assert.deepEqual(r.menuObject!.menuItems!.map(m => m.itemID), [1, 2, 3, 4])
})

test('host menu items are left out when they would exceed the menu limit', () => {
  const host = ['Change by voice', 'Delete app']
  assert.deepEqual(effectiveHostMenu(withMenu(LIMITS.menuItems - 2), host), host)
  assert.deepEqual(effectiveHostMenu(withMenu(LIMITS.menuItems - 1), host), [])
  assert.equal(labelsOf(renderPage(withMenu(LIMITS.menuItems - 1), {}, host))?.length, LIMITS.menuItems - 1)
})

test('a page without a menu gets a menu with just the host items', () => {
  const page: Page = { containers: [{ id: 't', type: 'text', text: 'x' }] }
  assert.deepEqual(labelsOf(renderPage(page, {}, ['Delete app'])), ['Delete app'])
  assert.equal(renderPage(page, {}).menuObject, undefined)
})

test('fitToBudget: under budget is unchanged', () => {
  const a = ['abc', 'defg']
  assert.deepEqual(fitToBudget(a, 10), a)
})

test('fitToBudget: one long string is cut with "...", short ones untouched', () => {
  const out = fitToBudget(['title', 'x'.repeat(100), 'hint'], 30)
  assert.equal(out[0], 'title')
  assert.equal(out[2], 'hint')
  assert.equal(out[1], 'x'.repeat(18) + '...')
  assert.equal(out.reduce((n, s) => n + s.length, 0), 30)
})

test('fitToBudget: many long strings share one cap and fit', () => {
  const out = fitToBudget(Array.from({ length: 5 }, () => 'y'.repeat(50)), 100)
  assert.ok(out.every(s => s.length === 20 && s.endsWith('...')))
})

test('fitToBudget: a cap below 4 has no "...", at least 1 character each', () => {
  const out = fitToBudget(Array.from({ length: 10 }, () => 'z'.repeat(50)), 20)
  assert.ok(out.every(s => s === 'zz'))
  const tiny = fitToBudget(Array.from({ length: 10 }, () => 'z'.repeat(50)), 10)
  assert.ok(tiny.every(s => s === 'z'))
})

test('a 5000 character state value made by a real set action stays inside the page budget', async () => {
  const page: Page = { containers: [{ id: 't', type: 'text', text: '{big}' }] }
  const s = newSession({ name: 'x', start: 'main', state: { big: 'a'.repeat(100) }, pages: { main: page } } as unknown as AppSpec)
  const io = { ask: async () => '', call: async () => ({ ok: true, text: '' }), confirm: async () => true, listen: async () => '', random: () => 0, changed: () => {} }
  for (let i = 0; i < 6; i++) await runActions(s, [{ do: 'set', key: 'big', to: '{big}{big}' }], io)
  assert.ok(String(s.state.big).length <= LIMITS.pageChars)
  assert.ok(totalChars(renderPage(page, s.state)) <= LIMITS.pageChars)
  await runActions(s, [{ do: 'set', key: 'big', to: 'q'.repeat(5000) }], io)
  assert.equal(String(s.state.big).length, LIMITS.pageChars)
})

test('8 long text containers fit the page, the short title untouched', () => {
  const page: Page = {
    containers: [
      { id: 'title', type: 'text', text: 'TITLE' },
      ...Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, type: 'text' as const, text: '{v}' })),
    ],
  }
  const r = renderPage(page, { v: 'w'.repeat(480) })
  assert.ok(totalChars(r) <= LIMITS.pageChars)
  assert.equal(r.textObject[0]!.content, 'TITLE')
})

test('a bound list of 20 long items plus a long text fits, every item at least 1 character', () => {
  const page: Page = {
    containers: [
      { id: 't', type: 'text', text: '{v}' },
      { id: 'l', type: 'list', itemsFrom: 'items' },
    ],
  }
  const r = renderPage(page, { v: 'w'.repeat(480), items: Array.from({ length: 20 }, () => 'i'.repeat(60)) })
  assert.ok(totalChars(r) <= LIMITS.pageChars)
  assert.ok(r.listObject[0]!.itemContainer!.itemName!.every(it => it.length >= 1))
})

// ---- host-only drawing options (tones, padding) ------------------------------------------

test('a made app renders byte for byte as before: no textColor field, padding 4', () => {
  for (const raw of Object.values(EXAMPLES)) {
    const spec = raw as AppSpec
    const s = newSession(spec)
    for (const page of Object.values(spec.pages)) {
      const plain = JSON.stringify(renderPage(page, s.state, ['Delete app']))
      assert.equal(JSON.stringify(renderPage(page, s.state, ['Delete app'], {})), plain)
      assert.ok(!plain.includes('textColor'), `${spec.name} sends textColor`)
      assert.ok(!plain.includes('"paddingLength":0'))
    }
  }
})

test('tones become textColor on the named text containers only', () => {
  const page: Page = { containers: [{ id: 'a', type: 'text', text: 'A' }, { id: 'b', type: 'text', text: 'B', input: true }] }
  const r = renderPage(page, {}, [], { tones: { a: 1 }, padding: 0 })
  assert.equal(r.textObject[0]!.textColor, 1)
  assert.ok(!('textColor' in r.textObject[1]!) || r.textObject[1]!.textColor === undefined)
  assert.ok(!JSON.stringify(r.textObject[1]).includes('textColor'))
  assert.equal(r.textObject[0]!.paddingLength, 0)
})

test('textOnlyChanges: a brightness-only change is an in-place update; unsetting one rebuilds', () => {
  const page: Page = { containers: [{ id: 'a', type: 'text', text: 'A', input: true }] }
  const dim = renderPage(page, {}, [], { tones: { a: 2 } })
  const bright = renderPage(page, {}, [], { tones: { a: 4 } })
  assert.deepEqual(textOnlyChanges(dim, bright)?.map(t => t.textColor), [4])
  assert.equal(textOnlyChanges(dim, renderPage(page, {})), null)
})
