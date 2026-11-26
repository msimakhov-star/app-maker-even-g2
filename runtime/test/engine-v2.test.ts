// Engine behaviour added in Spec v2: lists, listen, pick and the countdown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, LIMITS, TICKED, validateSpec, type Action, type AppSpec } from '@appmaker/shared'
import { countdownEnd, newSession, resumeCountdown, runActions, tickCountdown, type Io, type Session } from '../src/engine.ts'

const spec = (name: string): AppSpec => {
  const r = validateSpec(EXAMPLES[name])
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return r.spec
}

const fakeIo = (over: Partial<Io> = {}): Io => ({
  ask: async () => '',
  call: async () => ({ ok: true, text: '' }),
  confirm: async () => true,
  listen: async () => '',
  random: () => 0,
  changed: () => {},
  ...over,
})

/** A session with a list `items`, a string `heard`, a number `n` and the given starting list. */
function session(items: string[] = [], extraState: Record<string, string | number | boolean | string[]> = {}): Session {
  return newSession({
    version: 2,
    name: 'T',
    state: { items, heard: '', n: 0, ...extraState },
    start: 'main',
    pages: { main: { containers: [{ id: 't', type: 'text', text: 'x' }] } },
  })
}
const run = (s: Session, actions: Action[], io: Io = fakeIo(), extra = {}) => runActions(s, actions, io, extra)

// ---- push ---------------------------------------------------------------------

test('push appends the filled, trimmed text', async () => {
  const s = session(['a'], { heard: '  milk ' })
  await run(s, [{ do: 'push', key: 'items', value: '{heard}' }])
  assert.deepEqual(s.state.items, ['a', 'milk'])
})

test('push ignores empty text', async () => {
  const s = session(['a'])
  await run(s, [{ do: 'push', key: 'items', value: '{heard}' }])
  assert.deepEqual(s.state.items, ['a'])
})

test('push ignores a full list and clips long text', async () => {
  const full = Array.from({ length: LIMITS.listItems }, (_, i) => `i${i}`)
  const s = session(full)
  await run(s, [{ do: 'push', key: 'items', value: 'more' }])
  assert.equal((s.state.items as string[]).length, LIMITS.listItems)
  const t = session()
  await run(t, [{ do: 'push', key: 'items', value: 'x'.repeat(100) }])
  assert.equal((t.state.items as string[])[0]!.length, LIMITS.listStateItemChars)
})

// ---- tick / untick_all --------------------------------------------------------

test('tick ticks the selected item and a second tick unticks it', async () => {
  const s = session(['a', 'b'])
  await run(s, [{ do: 'tick', key: 'items' }], fakeIo(), { index: 1 })
  assert.deepEqual(s.state.items, ['a', `${TICKED}b`])
  await run(s, [{ do: 'tick', key: 'items' }], fakeIo(), { index: 1 })
  assert.deepEqual(s.state.items, ['a', 'b'])
})

test('tick out of range does nothing', async () => {
  const s = session(['a'])
  await run(s, [{ do: 'tick', key: 'items' }], fakeIo(), { index: 5 })
  await run(s, [{ do: 'tick', key: 'items' }], fakeIo(), { index: -1 })
  assert.deepEqual(s.state.items, ['a'])
})

test('untick_all unticks every item', async () => {
  const s = session([`${TICKED}a`, 'b', `${TICKED}c`])
  await run(s, [{ do: 'untick_all', key: 'items' }])
  assert.deepEqual(s.state.items, ['a', 'b', 'c'])
})

// ---- remove -------------------------------------------------------------------

test('remove selected, ticked and all', async () => {
  const s = session(['a', `${TICKED}b`, 'c'])
  await run(s, [{ do: 'remove', key: 'items', which: 'selected' }], fakeIo(), { index: 0 })
  assert.deepEqual(s.state.items, [`${TICKED}b`, 'c'])
  await run(s, [{ do: 'remove', key: 'items', which: 'ticked' }])
  assert.deepEqual(s.state.items, ['c'])
  await run(s, [{ do: 'remove', key: 'items', which: 'all' }])
  assert.deepEqual(s.state.items, [])
})

test('remove selected with a bad index does nothing', async () => {
  const s = session(['a'])
  await run(s, [{ do: 'remove', key: 'items', which: 'selected' }], fakeIo(), { index: 3 })
  assert.deepEqual(s.state.items, ['a'])
})

// ---- listen -------------------------------------------------------------------

test('listen stores what was heard, and the rest of the list runs', async () => {
  const s = session()
  const hints: string[] = []
  const io = fakeIo({ listen: async hint => (hints.push(hint), '  eggs ') })
  await run(s, [{ do: 'listen', into: 'heard', hint: 'Say an item' }, { do: 'push', key: 'items', value: '{heard}' }], io)
  assert.equal(s.state.heard, 'eggs')
  assert.deepEqual(s.state.items, ['eggs'])
  assert.deepEqual(hints, ['Say an item'])
})

test('listen with no hint uses a default', async () => {
  const hints: string[] = []
  await run(session(), [{ do: 'listen', into: 'heard' }], fakeIo({ listen: async h => (hints.push(h), 'x') }))
  assert.deepEqual(hints, ['Listening...'])
})

test('listen: nothing heard skips the rest of the list', async () => {
  const s = session([], { heard: 'old' })
  await run(s, [{ do: 'listen', into: 'heard' }, { do: 'push', key: 'items', value: 'never' }, { do: 'add', key: 'n', by: 1 }], fakeIo({ listen: async () => '  ' }))
  assert.equal(s.state.heard, 'old')
  assert.deepEqual(s.state.items, [])
  assert.equal(s.state.n, 0)
})

// ---- pick ---------------------------------------------------------------------

test('pick uses the injected random', async () => {
  const s = session([], { heard: '' })
  const pick: Action = { do: 'pick', from: ['Heads', 'Tails'], into: 'heard' }
  await run(s, [pick], fakeIo({ random: () => 0 }))
  assert.equal(s.state.heard, 'Heads')
  await run(s, [pick], fakeIo({ random: () => 0.5 }))
  assert.equal(s.state.heard, 'Tails')
  await run(s, [pick], fakeIo({ random: () => 0.999999 }))
  assert.equal(s.state.heard, 'Tails')
  await run(s, [pick], fakeIo({ random: () => 1 })) // never happens, but must not read past the end
  assert.equal(s.state.heard, 'Tails')
})

// ---- the shipped examples -----------------------------------------------------

test('shopping list: add by voice, tick, clear ticked', async () => {
  const s = newSession(spec('shopping-list'))
  const page = s.spec.pages.main!
  const io = fakeIo({ listen: async () => 'milk' })
  await runActions(s, page.menu![0]!.do, io)
  await runActions(s, page.menu![0]!.do, io)
  assert.deepEqual(s.state.items, ['milk', 'milk'])
  const list = page.containers[1]!
  await runActions(s, list.type === 'list' ? list.onSelect : undefined, io, { index: 0, item: 'milk' })
  assert.deepEqual(s.state.items, [`${TICKED}milk`, 'milk'])
  await runActions(s, page.menu![1]!.do, io)
  assert.deepEqual(s.state.items, ['milk'])
})

test('coin flip example: tap picks heads or tails', async () => {
  const s = newSession(spec('coin-flip'))
  await runActions(s, s.spec.pages.main!.on!.tap, fakeIo({ random: () => 0.7 }))
  assert.equal(s.state.result, 'Tails')
})

// ---- countdown ----------------------------------------------------------------

const timer = () => newSession(spec('rest-timer'))

test('tickCountdown counts down by the elapsed seconds', async () => {
  const s = timer()
  s.state.left = 30
  assert.equal(await tickCountdown(s, 1, fakeIo()), true)
  assert.equal(s.state.left, 29)
  assert.equal(await tickCountdown(s, 5, fakeIo()), true)
  assert.equal(s.state.left, 24)
  assert.equal(s.state.sets, 0)
})

test('tickCountdown ignores less than one second', async () => {
  const s = timer()
  s.state.left = 30
  assert.equal(await tickCountdown(s, 0.5, fakeIo()), false)
  assert.equal(s.state.left, 30)
})

test('tickCountdown floors at 0 and runs then once', async () => {
  const s = timer()
  s.state.left = 2
  assert.equal(await tickCountdown(s, 10, fakeIo()), true)
  assert.equal(s.state.left, 0)
  assert.equal(s.state.sets, 1)
  assert.equal(await tickCountdown(s, 1, fakeIo()), false) // at 0: nothing, and then does not run again
  assert.equal(s.state.sets, 1)
})

test('tickCountdown does nothing on a page without a countdown', async () => {
  const s = newSession(spec('coin-flip'))
  assert.equal(await tickCountdown(s, 1, fakeIo()), false)
})

test('an action that sets the countdown to 0 does not run then', async () => {
  const s = timer()
  s.state.left = 20
  await runActions(s, s.spec.pages.main!.on!.swipe_down, fakeIo())
  assert.equal(s.state.left, 0)
  assert.equal(await tickCountdown(s, 1, fakeIo()), false)
  assert.equal(s.state.sets, 0)
})

test('tap starts the rest timer at 30', async () => {
  const s = timer()
  await runActions(s, s.spec.pages.main!.on!.tap, fakeIo())
  assert.equal(s.state.left, 30)
})

// ---- countdown after time away (wall clock) -------------------------------------

const WALL = 1_000_000

test('countdownEnd is the wall time the countdown reaches 0, less the part second already gone', () => {
  const s = timer()
  s.state.left = 27
  assert.deepEqual(countdownEnd(s, WALL), { page: 'main', key: 'left', left: 27, endsAt: WALL + 27_000 })
  assert.equal(countdownEnd(s, WALL, 400)!.endsAt, WALL + 26_600)
})

test('countdownEnd is null when nothing is counting', () => {
  const s = timer()
  s.state.left = 0
  assert.equal(countdownEnd(s, WALL), null)
  assert.equal(countdownEnd(newSession(spec('coin-flip')), WALL), null)
})

test('resumeCountdown takes the time spent away off the state (the issue: 27 s, 20 s away, 7 s left)', async () => {
  const s = timer()
  s.state.left = 27
  const end = countdownEnd(s, WALL)!
  assert.equal(await resumeCountdown(s, end, WALL + 20_000, fakeIo()), true)
  assert.equal(s.state.left, 7)
  assert.equal(s.state.sets, 0)
})

test('resumeCountdown rounds a part second up, as the screen does', async () => {
  const s = timer()
  s.state.left = 10
  const end = countdownEnd(s, WALL)!
  await resumeCountdown(s, end, WALL + 3_500, fakeIo())
  assert.equal(s.state.left, 7)
})

test('resumeCountdown with no time away changes nothing', async () => {
  const s = timer()
  s.state.left = 10
  assert.equal(await resumeCountdown(s, countdownEnd(s, WALL)!, WALL + 200, fakeIo()), false)
  assert.equal(s.state.left, 10)
})

test('resumeCountdown after it ran out shows 0 and runs then exactly once', async () => {
  const s = timer()
  s.state.left = 5
  const end = countdownEnd(s, WALL)!
  assert.equal(await resumeCountdown(s, end, WALL + 600_000, fakeIo()), true)
  assert.equal(s.state.left, 0)
  assert.equal(s.state.sets, 1)
  // A second call with the same end (a double enter) must not run then again.
  assert.equal(await resumeCountdown(s, end, WALL + 700_000, fakeIo()), false)
  assert.equal(s.state.sets, 1)
})

test('resumeCountdown ignores an end that no longer fits the state, and a clock that went back', async () => {
  const s = timer()
  s.state.left = 20
  const end = countdownEnd(s, WALL)!
  s.state.left = 9 // changed since it was remembered
  assert.equal(await resumeCountdown(s, end, WALL + 5_000, fakeIo()), false)
  assert.equal(s.state.left, 9)
  s.state.left = 20
  assert.equal(await resumeCountdown(s, end, WALL - 5_000, fakeIo()), false)
  assert.equal(s.state.left, 20)
})
