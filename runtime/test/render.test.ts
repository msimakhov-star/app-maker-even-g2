// Rendering of lists bound to state, and the device limits that rendering must never break.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, LIMITS, TICKED, UNTICKED, validateSpec, type AppSpec, type ListContainer, type Page } from '@appmaker/shared'
import { effectiveHostMenu, isPlaceholder, renderPage, textOnlyChanges } from '../src/render.ts'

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
  const a = renderPage(page, { left: 30, sets: 0 })
  const b = renderPage(page, { left: 29, sets: 0 })
  const changes = textOnlyChanges(a, b)!
  assert.deepEqual(changes.map(t => t.content), ['0:29'])
  assert.deepEqual(textOnlyChanges(a, renderPage(page, { left: 30, sets: 0 })), [])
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
