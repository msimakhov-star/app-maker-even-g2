// One accepted and at least one rejected case per rule added in Spec v2.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateSpec, type Action, type Container, type Page } from '../src/index.ts'

const errorsOf = (spec: unknown) => {
  const r = validateSpec(spec)
  return r.ok ? [] : r.errors
}
const assertOk = (spec: unknown) => assert.deepEqual(errorsOf(spec), [])
const assertError = (spec: unknown, fragment: string) => {
  const errors = errorsOf(spec)
  assert.ok(errors.some(e => e.includes(fragment)), `expected an error containing "${fragment}", got:\n${errors.join('\n') || '(none)'}`)
}

/** A small valid app, with the pieces each test changes passed in. */
function app(opts: { state?: Record<string, unknown>; containers?: Container[]; on?: Page['on']; menu?: Page['menu']; countdown?: Page['countdown'] } = {}) {
  return {
    version: 2,
    name: 'T',
    state: { items: [], heard: '', n: 0, flag: false, msg: '', msg2: '', msg3: '', ...opts.state },
    start: 'main',
    pages: {
      main: {
        containers: opts.containers ?? [{ id: 't', type: 'text', text: 'hi', input: true }],
        ...(opts.on ? { on: opts.on } : {}),
        ...(opts.menu ? { menu: opts.menu } : {}),
        ...(opts.countdown ? { countdown: opts.countdown } : {}),
      },
    },
  }
}
const onTap = (...actions: Action[]) => app({ on: { tap: actions } })
const boundList = (extra: Record<string, unknown> = {}): Container =>
  ({ id: 'l', type: 'list', itemsFrom: 'items', ticks: true, input: true, ...extra }) as Container

// ---- state values -------------------------------------------------------------

test('state: a list of strings is accepted, a list that is too long or has long items is not', () => {
  assertOk(app({ state: { items: ['a', '[x] b'] } }))
  assertError(app({ state: { items: Array.from({ length: 21 }, () => 'x') } }), 'at most 20 items')
  assertError(app({ state: { items: ['x'.repeat(61)] } }), 'max 60 chars')
  assertOk(app({ state: { items: [`[x] ${'x'.repeat(60)}`] } })) // the tick prefix does not count
  assertError(app({ state: { items: [1] } }), 'list items must be strings')
})

// ---- set ----------------------------------------------------------------------

test('set: rejected on a list key', () => {
  assertOk(onTap({ do: 'set', key: 'n', to: 3 }))
  assertError(onTap({ do: 'set', key: 'items', to: 'x' }), 'set cannot change a list')
})

// ---- push / untick_all --------------------------------------------------------

test('push: needs a list key and a non-empty value with valid templates', () => {
  assertOk(onTap({ do: 'push', key: 'items', value: '{heard}' }))
  assertError(onTap({ do: 'push', key: 'n', value: 'x' }), 'push needs a list state key')
  assertError(onTap({ do: 'push', key: 'items', value: '  ' }), 'required non-empty string')
  assertError(onTap({ do: 'push', key: 'items', value: '{nobody}' }), '{nobody} is not a state key')
})

test('untick_all: needs a list key', () => {
  assertOk(onTap({ do: 'untick_all', key: 'items' }))
  assertError(onTap({ do: 'untick_all', key: 'n' }), 'untick_all needs a list state key')
})

// ---- tick ---------------------------------------------------------------------

test('tick: only in onSelect of a ticking list bound to that key', () => {
  assertOk(app({ containers: [boundList({ onSelect: [{ do: 'tick', key: 'items' }] })] }))
  assertError(onTap({ do: 'tick', key: 'items' }), 'only valid in the onSelect of a list container with itemsFrom "items"')
  assertError(
    app({ containers: [boundList({ ticks: false, onSelect: [{ do: 'tick', key: 'items' }] })] }),
    'needs ticks: true',
  )
  assertError(
    app({ state: { items: [], other: [] }, containers: [boundList({ onSelect: [{ do: 'tick', key: 'other' }] })] }),
    'only valid in the onSelect of a list container with itemsFrom "other"',
  )
})

// ---- remove -------------------------------------------------------------------

test('remove: ticked and all work anywhere, selected only in a bound onSelect', () => {
  assertOk(onTap({ do: 'remove', key: 'items', which: 'ticked' }, { do: 'remove', key: 'items', which: 'all' }))
  assertOk(app({ containers: [boundList({ onSelect: [{ do: 'remove', key: 'items', which: 'selected' }] })] }))
  assertError(onTap({ do: 'remove', key: 'items', which: 'selected' }), 'only valid in the onSelect')
  assertError(onTap({ do: 'remove', key: 'items', which: 'some' as never }), 'must be "selected", "ticked" or "all"')
  assertError(onTap({ do: 'remove', key: 'n', which: 'all' }), 'remove needs a list state key')
})

// ---- listen -------------------------------------------------------------------

test('listen: into a string key, hint at most 40 chars, not in countdown.then', () => {
  assertOk(onTap({ do: 'listen', into: 'heard', hint: 'Say an item' }, { do: 'push', key: 'items', value: '{heard}' }))
  assertError(onTap({ do: 'listen', into: 'n' }), 'must be a string state key')
  assertError(onTap({ do: 'listen', into: 'items' }), 'must be a string state key')
  assertError(onTap({ do: 'listen', into: 'heard', hint: 'x'.repeat(41) }), 'max 40 chars')
  assertError(
    app({ countdown: { key: 'n', then: [{ do: 'listen', into: 'heard' }] } }),
    'listen cannot run in countdown.then',
  )
})

// ---- pick ---------------------------------------------------------------------

test('pick: 2 to 20 options into a string key', () => {
  assertOk(onTap({ do: 'pick', from: ['Heads', 'Tails'], into: 'msg' }))
  assertError(onTap({ do: 'pick', from: ['Only'], into: 'msg' }), 'needs 2 to 20 options')
  assertError(onTap({ do: 'pick', from: Array.from({ length: 21 }, (_, i) => `o${i}`), into: 'msg' }), 'needs 2 to 20 options')
  assertError(onTap({ do: 'pick', from: ['a', ''], into: 'msg' }), 'non-empty string')
  assertError(onTap({ do: 'pick', from: ['a', 'x'.repeat(65)], into: 'msg' }), 'max 64 chars')
  assertError(onTap({ do: 'pick', from: ['a', 'b'], into: 'n' }), 'must be a string state key')
})

test('an unknown action lists all the actions', () => {
  assertError(onTap({ do: 'nope' } as never), 'set, add, toggle, go, call, ask_ai, push, tick, untick_all, remove, listen, pick')
})

// ---- list container -----------------------------------------------------------

test('list container: exactly one of items / itemsFrom', () => {
  assertOk(app({ containers: [boundList()] }))
  assertOk(app({ containers: [{ id: 'l', type: 'list', items: ['a'] }] }))
  assertError(app({ containers: [{ id: 'l', type: 'list', items: ['a'], itemsFrom: 'items' } as never] }), 'exactly one of items or itemsFrom')
  assertError(app({ containers: [{ id: 'l', type: 'list' } as never] }), 'exactly one of items or itemsFrom')
})

test('list container: itemsFrom must be a list key', () => {
  assertError(app({ containers: [boundList({ itemsFrom: 'n' })] }), 'itemsFrom: must be a list state key')
  assertError(app({ containers: [boundList({ itemsFrom: 'nope' })] }), 'itemsFrom: must be a list state key')
})

test('list container: ticks and empty only with itemsFrom, empty at most 64 chars', () => {
  assertOk(app({ containers: [boundList({ empty: 'Nothing yet' })] }))
  assertError(app({ containers: [{ id: 'l', type: 'list', items: ['a'], ticks: true } as never] }), 'ticks: only valid with itemsFrom')
  assertError(app({ containers: [{ id: 'l', type: 'list', items: ['a'], empty: 'x' } as never] }), 'empty: only valid with itemsFrom')
  assertError(app({ containers: [boundList({ empty: 'x'.repeat(65) })] }), 'max 64 chars')
})

test('page text budget counts static text only: a bound list adds nothing', () => {
  const big = (id: string): Container => ({ id, type: 'text', text: 'x'.repeat(480) })
  assertOk(app({ containers: [big('a'), big('b'), boundList()] }))
  assertError(app({ containers: [big('a'), big('b'), big('c')] }), 'page text is 1440 chars')
})

// ---- templates ----------------------------------------------------------------

test('templates: .left/.length/.done only on lists, :mmss only on numbers, bad refs reported', () => {
  const text = (t: string) => app({ containers: [{ id: 't', type: 'text', text: t }] })
  assertOk(text('{items.left} {items.length} {items.done} {n:mmss} {n} {items}'))
  assertError(text('{n.left}'), '.left needs a list state key')
  assertError(text('{msg:mmss}'), ':mmss needs a number state key')
  assertError(text('{items:mmss}'), ':mmss needs a number state key')
  assertError(text('{n:foo}'), '{n:foo} is not a valid reference')
  assertError(text('{n.a.b}'), '{n.a.b} is not a valid reference')
  assertError(text('{nobody.left}'), '{nobody} is not a state key')
})

test('templates: {index} and {item} exist only in onSelect, and take no suffix', () => {
  const sel = (value: string) => app({ containers: [boundList({ onSelect: [{ do: 'set', key: 'msg', to: value }] })] })
  assertOk(sel('{item} {index}'))
  assertError(sel('{item.left}'), '{item} takes no')
  assertError(onTap({ do: 'set', key: 'msg', to: '{item}' }), '{item} is not a state key')
})

// ---- countdown ----------------------------------------------------------------

test('countdown: key must be a number key, then is an action list', () => {
  assertOk(app({ countdown: { key: 'n', then: [{ do: 'add', key: 'n', by: 1 }] } }))
  assertOk(app({ countdown: { key: 'n' } }))
  assertError(app({ countdown: { key: 'msg' } }), 'countdown.key: must be a number state key')
  assertError(app({ countdown: { key: 'nope' } }), 'countdown.key: must be a number state key')
  assertError(app({ countdown: { key: 'n', then: 'x' as never } }), 'countdown.then: must be a list of actions')
})

// ---- safety: connector text must never reach the model -------------------------

const reader = (into: string): Action => ({ do: 'call', connector: 'telegram.read', into })

test('taint: ask_ai may use keys that no read connector touches', () => {
  assertOk(onTap(reader('msg'), { do: 'ask_ai', prompt: 'Say hi to {heard}', into: 'msg2' }))
  assertOk(onTap({ do: 'listen', into: 'heard' }, { do: 'ask_ai', prompt: 'Summarise: {heard}', into: 'msg' }))
})

test('taint: a prompt that references a key a read connector writes is rejected', () => {
  assertError(onTap(reader('msg'), { do: 'ask_ai', prompt: 'Summarise {msg}', into: 'heard' }), 'must never reach the model')
})

test('taint: spreads through set and push, in any order, to a fixed point', () => {
  // The reader is last and the ask_ai first: the rule must not depend on order.
  assertError(
    app({
      state: { msg2: '', msg3: '' },
      on: {
        tap: [
          { do: 'ask_ai', prompt: 'Reply to {heard}', into: 'msg' },
          { do: 'set', key: 'heard', to: 'From them: {msg2}' },
        ],
        swipe_up: [{ do: 'set', key: 'msg2', to: '{msg3}' }, reader('msg3')],
      },
    }),
    '{heard} holds text from a connector',
  )
  assertError(
    app({
      on: {
        tap: [reader('msg'), { do: 'push', key: 'items', value: 'got {msg}' }],
        swipe_up: [{ do: 'ask_ai', prompt: 'Explain {items}', into: 'heard' }],
      },
    }),
    '{items} holds text from a connector',
  )
})

test('taint: {item} in the onSelect of a list built from connector text is rejected', () => {
  assertError(
    app({
      containers: [boundList({ onSelect: [{ do: 'ask_ai', prompt: 'Explain {item}', into: 'msg' }] })],
      on: { tap: [reader('msg'), { do: 'push', key: 'items', value: '{msg}' }] },
    }),
    '{item} holds text from a connector',
  )
})

test('taint: listen does not taint', () => {
  assertOk(
    app({
      on: { tap: [{ do: 'listen', into: 'heard' }, { do: 'push', key: 'items', value: '{heard}' }] },
      menu: [{ label: 'Ask', do: [{ do: 'ask_ai', prompt: 'About {items}', into: 'msg' }] }],
    }),
  )
})

test('connectors that do not work are not in the contract (#58)', () => {
  for (const connector of ['calendar.next', 'notion.read']) {
    const r = validateSpec({ version: 2, name: 'T', state: { msg: '' }, start: 'main', pages: { main: { containers: [{ id: 'a', type: 'text', text: '{msg}' }], on: { tap: [{ do: 'call', connector, into: 'msg' }] } } } })
    assert.equal(r.ok, false, connector)
    assert.ok(!r.ok && r.errors.some(e => e.includes('connector')), connector)
  }
})

// ---- validator hardening (plan 001) -------------------------------------------

test('pages: JavaScript built-in names are not pages', () => {
  assertError({ ...app(), start: 'constructor' }, 'start')
  assertError(onTap({ do: 'go', page: 'toString' }), 'must name a page')
  assertOk(onTap({ do: 'go', page: 'main' }))
})

test('set: the value must match the type of the key', () => {
  assertOk(onTap({ do: 'set', key: 'n', to: 30 }))
  assertError(onTap({ do: 'set', key: 'n', to: '30' }), 'write 30, not "30"')
})

test('set: boolean and string keys', () => {
  assertError(onTap({ do: 'set', key: 'flag', to: 'yes' }), 'must be a boolean because "flag" is a boolean')
  assertOk(onTap({ do: 'set', key: 'flag', to: true }))
  assertOk(onTap({ do: 'set', key: 'msg', to: 'Count: {n}' }))
  assertError(onTap({ do: 'set', key: 'msg', to: 5 }), 'must be a string because "msg" is a string')
})

test('ask_ai: into must be a string key', () => {
  assertError(onTap({ do: 'ask_ai', prompt: 'hi', into: 'n' }), 'must be a string state key')
  assertOk(onTap({ do: 'ask_ai', prompt: 'hi', into: 'msg' }))
})

test('call: into must be a string key', () => {
  assertError(onTap({ do: 'call', connector: 'telegram.read', into: 'items' }), 'must be a string state key')
  assertOk(onTap({ do: 'call', connector: 'telegram.read', into: 'msg' }))
})

test('connector text: {item} of a list with fixed items built from connector text is blocked', () => {
  assertError(
    app({
      containers: [{ id: 'a', type: 'list', items: ['{msg}'], input: true, onSelect: [{ do: 'ask_ai', prompt: '{item}', into: 'msg2' }] } as Container],
      on: { tap: [{ do: 'call', connector: 'telegram.read', into: 'msg' }] },
    }),
    'text from a connector',
  )
})

test('connector text: {item} copied from a tainted bound list is blocked', () => {
  assertError(
    app({
      containers: [boundList({ ticks: false, onSelect: [{ do: 'set', key: 'msg2', to: '{item}' }] })],
      on: {
        swipe_up: [{ do: 'call', connector: 'telegram.read', into: 'msg' }, { do: 'push', key: 'items', value: '{msg}' }],
        swipe_down: [{ do: 'ask_ai', prompt: '{msg2}', into: 'msg3' }],
      },
    }),
    'text from a connector',
  )
})

test('connector text: controls that must still pass', () => {
  assertOk(
    app({
      containers: [{ id: 'a', type: 'list', items: ['Dogs', 'Cats'], input: true, onSelect: [{ do: 'ask_ai', prompt: 'One fact about {item}', into: 'msg' }] } as Container],
    }),
  )
  assertOk(
    app({
      containers: [{ id: 't', type: 'text', text: '{msg}', input: true }],
      on: { tap: [{ do: 'call', connector: 'telegram.read', into: 'msg' }], swipe_up: [{ do: 'ask_ai', prompt: 'a joke', into: 'msg2' }] },
    }),
  )
})
