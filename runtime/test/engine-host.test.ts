// Pure helpers the glasses host uses: the current page, list selection and the countdown clock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TICKED, type AppSpec } from '@appmaker/shared'
import { CountdownClock, currentPage, newSession, selectItem } from '../src/engine.ts'

const spec: AppSpec = {
  name: 'Lists',
  start: 'main',
  state: { items: [`${TICKED}milk`, 'eggs'], empty: [] },
  pages: {
    main: {
      containers: [
        { id: 'title', type: 'text', text: 'Hi' },
        { id: 'fixed', type: 'list', items: ['one', 'two'], input: true, onSelect: [{ do: 'set', key: 'x', to: '{item}' }] },
        { id: 'bound', type: 'list', itemsFrom: 'items', ticks: true, input: true, onSelect: [{ do: 'tick', key: 'items' }] },
        { id: 'blank', type: 'list', itemsFrom: 'empty', input: true, onSelect: [{ do: 'untick_all', key: 'empty' }] },
        { id: 'plain', type: 'list', items: ['a'], input: true },
      ],
    },
    other: { containers: [{ id: 't', type: 'text', text: 'other' }] },
  },
} as unknown as AppSpec

test('currentPage follows the session page', () => {
  const s = newSession(spec)
  assert.equal(currentPage(s), spec.pages.main)
  s.page = 'other'
  assert.equal(currentPage(s), spec.pages.other)
})

test('selectItem on a fixed list uses the drawn name, else the fixed item', () => {
  const s = newSession(spec)
  const drawn = selectItem(s, 'fixed', 1, 'two (drawn)')
  assert.deepEqual(drawn?.extra, { index: 1, item: 'two (drawn)' })
  assert.equal(drawn?.actions, (spec.pages.main!.containers[1] as { onSelect: unknown }).onSelect)
  assert.deepEqual(selectItem(s, 'fixed', 0)?.extra, { index: 0, item: 'one' })
})

test('selectItem on a bound list reads state without the tick prefix, whatever was drawn', () => {
  const s = newSession(spec)
  assert.deepEqual(selectItem(s, 'bound', 0, '[x] milk')?.extra, { index: 0, item: 'milk' })
  assert.deepEqual(selectItem(s, 'bound', 1, '[ ] eggs')?.extra, { index: 1, item: 'eggs' })
})

test('selectItem on a bound list that is empty (the placeholder row) is null', () => {
  assert.equal(selectItem(newSession(spec), 'blank', 0, '(empty)'), null)
})

test('selectItem on a list without onSelect is null', () => {
  assert.equal(selectItem(newSession(spec), 'plain', 0, 'a'), null)
})

test('selectItem on an unknown or non-list container is null', () => {
  const s = newSession(spec)
  assert.equal(selectItem(s, 'nope', 0), null)
  assert.equal(selectItem(s, 'title', 0), null)
})

const clockAt = () => {
  let t = 0
  const clock = new CountdownClock(() => t)
  return { clock, at: (ms: number) => void (t = ms) }
}
const pageA = spec.pages.main!
const pageB = spec.pages.other!

test('CountdownClock: the first call only sets the baseline', () => {
  const { clock, at } = clockAt()
  at(5000)
  assert.equal(clock.elapsed(pageA, true), 0)
})

test('CountdownClock: 1000 ms later is one second', () => {
  const { clock, at } = clockAt()
  at(0)
  clock.elapsed(pageA, true)
  at(1000)
  assert.equal(clock.elapsed(pageA, true), 1)
})

test('CountdownClock: less than a second is nothing and keeps the baseline', () => {
  const { clock, at } = clockAt()
  at(0)
  clock.elapsed(pageA, true)
  at(600)
  assert.equal(clock.elapsed(pageA, true), 0)
  at(1100)
  assert.equal(clock.elapsed(pageA, true), 1)
})

test('CountdownClock: carries the remainder into the next call', () => {
  const { clock, at } = clockAt()
  at(0)
  clock.elapsed(pageA, true)
  at(1500)
  assert.equal(clock.elapsed(pageA, true), 1)
  at(2000) // 500 ms since the last tick plus the 500 ms carried
  assert.equal(clock.elapsed(pageA, true), 1)
})

test('CountdownClock: a delayed timer reports every second that passed', () => {
  const { clock, at } = clockAt()
  at(0)
  clock.elapsed(pageA, true)
  at(3200)
  assert.equal(clock.elapsed(pageA, true), 3)
})

test('CountdownClock: a different page restarts the baseline', () => {
  const { clock, at } = clockAt()
  at(0)
  clock.elapsed(pageA, true)
  at(5000)
  assert.equal(clock.elapsed(pageB, true), 0)
  at(6000)
  assert.equal(clock.elapsed(pageB, true), 1)
})

test('CountdownClock: not running restarts the baseline', () => {
  const { clock, at } = clockAt()
  at(0)
  clock.elapsed(pageA, true)
  at(5000)
  assert.equal(clock.elapsed(pageA, false), 0)
  at(5500)
  assert.equal(clock.elapsed(pageA, true), 0) // a new baseline, not 5 seconds
  at(6500)
  assert.equal(clock.elapsed(pageA, true), 1)
})
