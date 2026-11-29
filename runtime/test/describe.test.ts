// describeSpec: plain-language summary of the shipped example apps and edge cases.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONNECTORS, EXAMPLES, validateSpec, type AppSpec } from '@appmaker/shared'
import { CONNECTOR_LABELS, describeAction, describeSpec } from '../src/describe.ts'

const all = (): AppSpec[] =>
  Object.values(EXAMPLES).map(e => {
    const r = validateSpec(e)
    assert.ok(r.ok)
    return r.spec
  })
const byName = (name: string): AppSpec => {
  const s = all().find(e => e.name === name)
  assert.ok(s, name)
  return s
}

test('push-ups: tap, swipe down and the menu item in plain words', () => {
  const d = describeSpec(byName('Push-ups'))
  assert.equal(d.name, 'Push-ups')
  assert.equal(d.about, 'Tap to count push-ups, save the set to Notion')
  assert.equal(d.start.gestures.tap, 'Adds 1 to count')
  assert.equal(d.start.gestures.swipe_up, null)
  assert.equal(d.start.gestures.swipe_down, 'Sets count to 0')
  assert.deepEqual(d.start.menu, [{ label: 'Save to Notion', does: 'Adds a note to Notion (asks you to confirm first)' }])
  assert.deepEqual(d.others, [])
})

test('shopping list: a tap is what the list does with the tapped row, not "nothing"', () => {
  const d = describeSpec(byName('Shopping list'))
  // The page has no on.tap: the list takes the input and its onSelect ticks the row.
  assert.equal(d.start.gestures.tap, 'Ticks or unticks the selected item in items')
  // A page whose input is a text container still reads on.tap.
  assert.equal(describeSpec(byName('Push-ups')).start.gestures.tap, 'Adds 1 to count')
  // A list that takes the input but has no onSelect keeps on.tap.
  const spec = structuredClone(byName('Shopping list'))
  const page = spec.pages[spec.start]!
  const list = page.containers.find(c => c.type === 'list')!
  if (list.type === 'list') delete list.onSelect
  page.on = { tap: [{ do: 'untick_all', key: 'items' }] }
  assert.equal(describeSpec(spec).start.gestures.tap, 'Unticks everything in items')
})

test('every example describes without raw action JSON', () => {
  for (const spec of all()) {
    const d = describeSpec(spec)
    assert.ok(d.name.length > 0)
    assert.ok(!JSON.stringify(d).includes('"do"'), spec.name)
  }
})

test('several actions are joined in order, other pages and countdowns are described', () => {
  const spec: AppSpec = {
    version: 2,
    name: 'T',
    state: { n: 5 },
    start: 'a',
    pages: {
      a: {
        containers: [{ id: 't', type: 'text', text: '{n}' }],
        on: { swipe_up: [{ do: 'set', key: 'n', to: 20 }, { do: 'go', page: 'b' }] },
      },
      b: { containers: [{ id: 't', type: 'text', text: 'b' }], countdown: { key: 'n', then: [{ do: 'go', page: 'a' }] } },
    },
  }
  const d = describeSpec(spec)
  assert.equal(d.start.gestures.swipe_up, 'Sets n to 20, then goes to the "b" page')
  assert.equal(d.others.length, 1)
  assert.equal(d.others[0]!.id, 'b')
  assert.equal(d.others[0]!.countdown, 'Counts down n every second, then goes to the "a" page')
})

test('negative add, list actions and a missing start page', () => {
  assert.equal(describeAction({ do: 'add', key: 'n', by: -1 }), 'Takes 1 off n')
  assert.equal(describeAction({ do: 'remove', key: 'l', which: 'ticked' }), 'Removes ticked items from l')
  assert.equal(describeAction({ do: 'pick', from: ['a', 'b'], into: 'x' }), 'Picks one of 2 options at random and keeps it in x')
  const spec = { ...byName('Push-ups'), start: 'gone' }
  assert.equal(describeSpec(spec).start.id, 'main')
})

test('every connector has a plain label, so none falls back to its raw name', () => {
  for (const c of CONNECTORS) {
    assert.ok(CONNECTOR_LABELS[c], `no label for ${c}`)
    assert.ok(!CONNECTOR_LABELS[c].includes(c), `label for ${c} shows the raw name`)
  }
  assert.equal(describeAction({ do: 'call', connector: 'telegram.remind' }), 'Sets a Telegram reminder')
})
