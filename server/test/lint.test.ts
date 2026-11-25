import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, validateSpec, type AppSpec } from '@appmaker/shared'
import { lintSpec } from '../src/lint.ts'

/** The spec must pass the validator: the point is what lint catches that validation lets through. */
function spec(o: Record<string, unknown>): AppSpec {
  const v = validateSpec({ version: 2, name: 'T', state: {}, start: 'main', ...o })
  assert.ok(v.ok, v.ok ? '' : v.errors.join('; '))
  return v.spec
}
const txt = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'a', type: 'text', text, ...extra })
const one = (page: Record<string, unknown>, state: Record<string, unknown> = {}) => spec({ state, pages: { main: page } })
const paths = (s: AppSpec) => lintSpec(s).map(f => f.path)

test('every example is lint clean', () => {
  for (const [name, raw] of Object.entries(EXAMPLES)) {
    const v = validateSpec(raw)
    assert.ok(v.ok, name)
    assert.deepEqual(lintSpec(v.spec), [], name)
  }
})

test('rule 1 tap claim', () => {
  const lie = one({ containers: [txt('Tap: start')] })
  assert.deepEqual(paths(lie), ['pages.main'])
  assert.match(lintSpec(lie)[0]!.message, /main/)
  // near misses
  assert.deepEqual(lintSpec(one({ containers: [txt('Double tap: back')] })), [])
  assert.deepEqual(lintSpec(one({ containers: [txt('Tap, then long press: more')] })), [])
  assert.deepEqual(lintSpec(one({ containers: [txt('Tap and hold')] })), [])
  assert.deepEqual(lintSpec(one({ containers: [{ id: 'l', type: 'list', items: ['Tap water', 'Bread'] }] })), [])
  assert.deepEqual(lintSpec(one({ containers: [txt('Tap: start')], on: { tap: [{ do: 'add', key: 'n', by: 1 }] } }, { n: 0 })), [])
  // a tap on a list with onSelect does something
  assert.deepEqual(
    lintSpec(one({ containers: [txt('Tap an item'), { id: 'l', type: 'list', itemsFrom: 'xs', input: true, onSelect: [{ do: 'remove', key: 'xs', which: 'selected' }] }] }, { xs: [] })),
    [],
  )
  // the claim can live in a state value shown by a text
  assert.deepEqual(paths(one({ containers: [txt('{s}')] }, { s: 'Tap: go' })), ['pages.main'])
})

test('rule 2 swipe label', () => {
  assert.deepEqual(paths(one({ containers: [txt('Swipe up: next')] })), ['pages.main.on.swipe_up'])
  assert.deepEqual(paths(one({ containers: [txt('Swipe down : back')] })), ['pages.main.on.swipe_down'])
  assert.deepEqual(lintSpec(one({ containers: [txt('Swipe to read on')] })), [])
  assert.deepEqual(lintSpec(one({ containers: [txt('Swipe up: next')], on: { swipe_up: [{ do: 'set', key: 'n', to: 1 }] } }, { n: 0 })), [])
})

test('rule 3 menu claim', () => {
  assert.deepEqual(paths(one({ containers: [txt('Open the menu to add')] })), ['pages.main.menu'])
  assert.deepEqual(lintSpec(one({ containers: [txt('Open the menu to add')], menu: [{ label: 'Reset', do: [{ do: 'set', key: 'n', to: 0 }] }] }, { n: 1 })), [])
  assert.deepEqual(paths(one({ containers: [txt('Menu: add item')] })), ['pages.main.menu'])
  assert.deepEqual(paths(one({ containers: [txt('Long press for the menu')] })), ['pages.main.menu'])
  assert.deepEqual(lintSpec(one({ containers: [txt('Menus are great')] })), [])
  // a restaurant phrase is not a promise about the glasses menu
  assert.deepEqual(lintSpec(one({ containers: [txt('The menu, please.')] })), [])
})

test('rule 4 tick boxes that cannot be ticked', () => {
  const list = (onSelect: unknown[]) => one({ containers: [{ id: 'l', type: 'list', itemsFrom: 'xs', ticks: true, input: true, onSelect }] }, { xs: ['a'] })
  assert.deepEqual(paths(list([{ do: 'remove', key: 'xs', which: 'selected' }])), ['pages.main.containers.l'])
  assert.deepEqual(lintSpec(list([{ do: 'tick', key: 'xs' }])), [])
})

test('rule 5 hand-made tick boxes', () => {
  assert.deepEqual(paths(one({ containers: [txt('[ ] keys\n[x] wallet')] })), ['pages.main.containers.a'])
  assert.deepEqual(paths(one({ containers: [{ id: 'l', type: 'list', items: ['[ ] keys', 'phone'] }] })), ['pages.main.containers.l'])
  assert.deepEqual(lintSpec(one({ containers: [{ id: 'l', type: 'list', items: ['keys', 'x marks the spot'] }] })), [])
})

test('rule 6 a countdown that cannot start', () => {
  const page = (on?: unknown) => ({ containers: [txt('{t:mmss}')], countdown: { key: 't' }, ...(on ? { on } : {}) })
  assert.deepEqual(paths(one(page(), { t: 0 })), ['pages.main.countdown'])
  assert.deepEqual(paths(one(page({ tap: [{ do: 'set', key: 't', to: 0 }] }), { t: 0 })), ['pages.main.countdown'])
  assert.deepEqual(lintSpec(one(page({ swipe_up: [{ do: 'set', key: 't', to: 30 }] }), { t: 0 })), [])
  assert.deepEqual(lintSpec(one(page({ swipe_up: [{ do: 'add', key: 't', by: 10 }] }), { t: 0 })), [])
  assert.deepEqual(lintSpec(one(page(), { t: 60 })), [])
})

test('rule 7 a clock that never runs', () => {
  assert.deepEqual(paths(one({ containers: [txt('Left {t:mmss}')] }, { t: 90 })), ['state.t'])
  assert.deepEqual(lintSpec(one({ containers: [txt('Left {t:mmss}')], countdown: { key: 't' } }, { t: 90 })), [])
  assert.deepEqual(lintSpec(one({ containers: [txt('Left {t}')] }, { t: 90 })), [])
})

test('rule 8 a page nobody can reach', () => {
  const pages = (links: unknown[]) => ({
    main: { containers: [txt('Home')], on: { swipe_up: links } },
    b: { containers: [txt('B')], on: { swipe_up: [{ do: 'go', page: 'c' }] } },
    c: { containers: [txt('C')] },
  })
  // b and c point at each other's side, but nothing from main leads in
  assert.deepEqual(paths(spec({ pages: pages([]) })), ['pages.b', 'pages.c'])
  assert.deepEqual(paths(spec({ pages: pages([{ do: 'go', page: 'b' }]) })), [])
  // reachable only through a menu or a countdown still counts
  assert.deepEqual(
    lintSpec(
      spec({
        state: { t: 5 },
        pages: {
          main: { containers: [txt('{t}')], countdown: { key: 't', then: [{ do: 'go', page: 'b' }] } },
          b: { containers: [txt('B')] },
        },
      }),
    ),
    [],
  )
})

test('rule 9 a result nobody sees', () => {
  const listen = (extra: unknown[] = []) => one({ containers: [txt('Hi')], on: { swipe_up: [{ do: 'listen', into: 'h' }, ...extra] } }, { h: '', xs: [] })
  assert.deepEqual(paths(listen()), ['state.h'])
  assert.deepEqual(paths(one({ containers: [txt('Hi')], on: { swipe_up: [{ do: 'pick', from: ['a', 'b'], into: 'h' }] } }, { h: '' })), ['state.h'])
  assert.deepEqual(lintSpec(listen([{ do: 'push', key: 'xs', value: '{h}' }])), [])
  assert.deepEqual(lintSpec(one({ containers: [txt('Said: {h}')], on: { swipe_up: [{ do: 'listen', into: 'h' }] } }, { h: '' })), [])
})

test('rule 10 an add of 0 does nothing (the spoken prices case)', () => {
  const lie = one(
    { containers: [txt('{total}'), txt('Tap: add a price', { id: 'b' })], on: { tap: [{ do: 'listen', into: 'h' }, { do: 'set', key: 'last', to: '{h}' }, { do: 'add', key: 'total', by: 0 }] } },
    { total: 0, h: '', last: '' },
  )
  assert.ok(paths(lie).includes('state.total'))
  assert.match(lintSpec(lie).find(f => f.path === 'state.total')!.message, /cannot be turned into a number/)
  // a real add is clean
  assert.deepEqual(lintSpec(one({ containers: [txt('{n}'), txt('Tap: +1', { id: 'b' })], on: { tap: [{ do: 'add', key: 'n', by: 1 }] } }, { n: 0 })), [])
})

test('rule 10 on the exact app the spoken test produced for "I\'ll say the prices"', async () => {
  const { readFileSync } = await import('node:fs')
  const raw = JSON.parse(readFileSync(new URL('./fixtures/spoken-9-pretend-total.json', import.meta.url), 'utf8'))
  const v = validateSpec(raw)
  assert.ok(v.ok, 'the pretend app is valid, which is the point')
  assert.ok(lintSpec(v.spec).some(f => /adds 0/.test(f.message)))
})
