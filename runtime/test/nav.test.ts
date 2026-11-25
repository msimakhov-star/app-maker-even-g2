// The screen stack: which screen is drawn, and who is told when.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { View } from '../src/host/display.ts'
import { Nav, type Screen } from '../src/host/screen.ts'

const setup = () => {
  const shown: View[] = []
  const log: string[] = []
  const screen = (name: string): Screen => ({
    view: () => ({ page: { containers: [{ id: name, type: 'text', text: name }] } }) as View,
    on: () => {},
    enter: () => void log.push(`enter ${name}`),
    leave: removed => void log.push(`leave ${name} ${removed ? 'removed' : 'covered'}`),
  })
  const nav = new Nav(v => void shown.push(v))
  const shownIds = () => shown.map(v => v.page.containers[0]!.id)
  return { nav, log, screen, shownIds }
}

test('reset shows the screen and removes the old stack, top first', () => {
  const { nav, log, screen, shownIds } = setup()
  const a = screen('a')
  const b = screen('b')
  const c = screen('c')
  nav.reset(a)
  nav.push(b)
  log.length = 0
  nav.reset(c)
  assert.deepEqual(log, ['leave b removed', 'leave a removed', 'enter c'])
  assert.equal(nav.depth, 1)
  assert.equal(nav.top, c)
  assert.equal(shownIds().at(-1), 'c')
})

test('push covers the top (not removed) and pop uncovers it', () => {
  const { nav, log, screen, shownIds } = setup()
  const a = screen('a')
  const b = screen('b')
  nav.reset(a)
  log.length = 0
  nav.push(b)
  assert.deepEqual(log, ['leave a covered', 'enter b'])
  log.length = 0
  nav.pop()
  assert.deepEqual(log, ['leave b removed', 'enter a'])
  assert.equal(nav.top, a)
  assert.deepEqual(shownIds(), ['a', 'b', 'a'])
})

test('replace swaps the top and removes the old one', () => {
  const { nav, log, screen } = setup()
  const a = screen('a')
  const b = screen('b')
  const c = screen('c')
  nav.reset(a)
  nav.push(b)
  log.length = 0
  nav.replace(c)
  assert.deepEqual(log, ['leave b removed', 'enter c'])
  assert.equal(nav.depth, 2)
  assert.ok(nav.isTop(c))
  nav.pop()
  assert.ok(nav.isTop(a))
})

test('popTo removes everything above, draws once, and ignores a screen that is not there', () => {
  const { nav, log, screen, shownIds } = setup()
  const a = screen('a')
  const b = screen('b')
  const c = screen('c')
  nav.reset(a)
  nav.push(b)
  nav.push(c)
  log.length = 0
  const drawn = shownIds().length
  nav.popTo(a)
  assert.deepEqual(log, ['leave c removed', 'leave b removed', 'enter a'])
  assert.equal(shownIds().length, drawn + 1)
  nav.popTo(screen('elsewhere'))
  assert.ok(nav.isTop(a))
  assert.equal(shownIds().length, drawn + 1)
})

test('the last screen is never popped', () => {
  const { nav, screen } = setup()
  const a = screen('a')
  nav.reset(a)
  nav.pop()
  assert.ok(nav.isTop(a))
})

test('leaveAll tells every screen it is removed, top first', () => {
  const { nav, log, screen } = setup()
  nav.reset(screen('a'))
  nav.push(screen('b'))
  log.length = 0
  nav.leaveAll()
  assert.deepEqual(log, ['leave b removed', 'leave a removed'])
})

test('isTop and has', () => {
  const { nav, screen } = setup()
  const a = screen('a')
  const b = screen('b')
  nav.reset(a)
  nav.push(b)
  assert.ok(nav.isTop(b) && !nav.isTop(a))
  assert.ok(nav.has(a) && nav.has(b) && !nav.has(screen('x')))
})
