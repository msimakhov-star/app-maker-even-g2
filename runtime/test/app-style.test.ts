// Made apps in the card style (host/app-style.ts): every real page stays on screen, keeps its
// containers, and keeps its layout whatever the state; a state change is still an in-place update.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EXAMPLES, LIMITS, fill, validateSpec, type AppSpec, type Container, type Page, type StateValue } from '@appmaker/shared'
import { ImageRawDataUpdateResult } from '@evenrealities/even_hub_sdk'
import { VALUE_MIN_LINES, styleAppPage, templateLines } from '../src/host/app-style.ts'
import { GRID, LIST_W, LIST_X, TONE, lineY } from '../src/host/card.ts'
import { createDisplay, type DrawBridge, type View } from '../src/host/display.ts'
import { lensBoxes } from '../src/lens.ts'
import { renderPage } from '../src/render.ts'
import type { AppScreen } from '../src/screens/app.ts'
import { example, fakeHost, tap, type Fake } from './fake-host.ts'

const eval_ = JSON.parse(readFileSync(new URL('../../server/eval/results/latest.json', import.meta.url), 'utf8')) as {
  rows: Array<{ spec?: AppSpec }>
}
const specs: Array<[string, AppSpec]> = [
  ...Object.entries(EXAMPLES).map(([k, raw]): [string, AppSpec] => {
    const r = validateSpec(raw)
    if (!r.ok) throw new Error(r.errors.join('\n'))
    return [`example ${k}`, r.spec as AppSpec]
  }),
  ...eval_.rows.flatMap((r, i): Array<[string, AppSpec]> => (r.spec ? [[`eval ${i} ${r.spec.name}`, r.spec]] : [])),
]
const pages = specs.flatMap(([name, spec]) => Object.entries(spec.pages).map(([id, page]) => ({ name: `${name}/${id}`, spec, page })))

/** Two different states for a spec: its start state, and every value changed (numbers, text, lists). */
function twoStates(spec: AppSpec): Array<Record<string, StateValue>> {
  const other = Object.fromEntries(
    Object.entries(spec.state).map(([k, v]) => [
      k,
      typeof v === 'number' ? v + 1234 : Array.isArray(v) ? ['a much longer item than before', 'two', 'three'] : 'Sent to the group at 18:05, all good',
    ]),
  )
  return [spec.state, other]
}

type Box = { x: number; y: number; w: number; h: number }
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

test('every example and eval page stays on screen, never overlaps, and keeps its containers', () => {
  assert.ok(pages.length >= 70, `only ${pages.length} pages`)
  for (const { name, spec, page } of pages) {
    const styled = styleAppPage(page, spec.state)
    const cs = styled.page.containers
    assert.equal(cs.length, page.containers.length, name)
    cs.forEach((c, i) => {
      const o = page.containers[i]!
      // Same container, only the box added: id, type, text/items, input all as before.
      const { x, y, w, h, ...rest } = c
      const { x: ox, y: oy, w: ow, h: oh, ...orest } = o
      assert.deepEqual(rest, orest, `${name} ${c.id}`)
      if (styled.page === page) return
      assert.ok(x! >= 0 && y! >= 0 && w! > 0 && h! > 0, `${name} ${c.id} box`)
      assert.ok(x! + w! <= LIMITS.screenWidth && y! + h! <= LIMITS.screenHeight, `${name} ${c.id} off screen`)
      for (const d of cs.slice(i + 1)) assert.ok(!overlaps(c as Box, d as Box), `${name}: ${c.id} overlaps ${d.id}`)
      // A text box is never shorter than its template needs (an overflowing input box could scroll).
      if (c.type === 'text') assert.ok(h! >= GRID.pitch * templateLines(c.text), `${name} ${c.id} too short`)
    })
    // Everything else on the page (gestures, menu, countdown) is the same.
    assert.deepEqual({ ...styled.page, containers: undefined }, { ...page, containers: undefined }, name)
  }
})

test('the layout of every page is the same for two different states', () => {
  for (const { name, spec, page } of pages) {
    const styled = styleAppPage(page, spec.state)
    const shape = (state: Record<string, StateValue>) => {
      const r = renderPage(styled.page, state, [], { tones: styled.tones, padding: styled.padding })
      return [...r.textObject, ...r.listObject].map(c => [c.xPosition, c.yPosition, c.width, c.height, c.containerName])
    }
    const [a, b] = twoStates(spec)
    assert.deepEqual(shape(a!), shape(b!), name)
    // The same page object gives the same styled object, so the display sees the same page.
    assert.equal(styleAppPage(page, spec.state), styled, name)
  }
})

test('a layout that is only a full-width stack in order is styled like no layout', () => {
  const t = (id: string, text: string, y?: number, h?: number) =>
    ({ id, type: 'text', text, ...(y === undefined ? {} : { x: 0, y, w: 576, h }) }) as Container
  const l = (y?: number, h?: number) => ({ id: 'items', type: 'list', itemsFrom: 'items', input: true, ...(y === undefined ? {} : { x: 0, y, w: 576, h }) }) as Container
  const shapes: Record<string, Page> = {
    shopping: example('shopping-list').pages.main!,
    // Leaving checklist: a title with no layout over a placed list.
    leaving: { containers: [t('title', 'LEAVING: {items.left} left   Menu: tap, then hold'), l(40, 248)] },
    bus: { containers: [t('title', 'BUS TIMES', 0, 40), l(40, 200), t('hint', 'Tap: refresh', 240, 48)] },
    tennis: { containers: [t('title', 'TABLE TENNIS   Menu: tap, then hold', 0, 60), t('score', 'Me {me}  -  {sam} Sam', 60, 140), t('hint', 'Tap: me +1   Swipe up: Sam +1', 200, 88)] },
  }
  const kinds = { me: 0, sam: 0, items: [] }
  for (const [name, page] of Object.entries(shapes)) {
    const s = styleAppPage(page, kinds)
    assert.notEqual(s.page, page, name)
    assert.equal(s.padding, 0, name)
    assert.equal(s.tones![page.containers[0]!.id], TONE.dim, name)
    const list = s.page.containers.find(c => c.type === 'list')
    if (list) assert.deepEqual([list.x, list.w], [LIST_X, LIST_W], name)
  }
  assert.equal(styleAppPage(shapes.tennis!, kinds).tones!.hint, TONE.faint)
})

test('any other layout is left exactly as it is', () => {
  const box = (id: string, x: number, y: number, w: number, h: number) => ({ id, type: 'text', text: id, x, y, w, h }) as Container
  const others: Page[] = [
    { containers: [box('left', 0, 0, 288, 288), box('right', 288, 0, 288, 288)] }, // side by side
    { containers: [box('a', 0, 144, 576, 144), box('b', 0, 0, 576, 144)] }, // out of order
    { containers: [box('a', 0, 0, 576, 160), box('b', 0, 140, 576, 148)] }, // overlapping
    { containers: [box('a', 20, 0, 536, 100), box('b', 0, 100, 576, 100)] }, // inset
  ]
  for (const page of others) {
    const s = styleAppPage(page)
    assert.equal(s.page, page)
    assert.deepEqual(Object.keys(s), ['page'])
  }
})

test('the off switch gives the page as it is, so the draw equals today', () => {
  for (const { name, spec, page } of pages) {
    const off = styleAppPage(page, spec.state, false)
    assert.deepEqual(Object.keys(off), ['page'], name)
    assert.equal(off.page, page, name)
    const state = spec.state
    assert.deepEqual(
      JSON.stringify(renderPage(off.page, state, ['Keep this app'], { tones: off.tones, padding: off.padding })),
      JSON.stringify(renderPage(page, state, ['Keep this app'])),
      name,
    )
  }
})

test('roles: title dim on line 0, body strong, gesture hints faint and bottom aligned to line 9', () => {
  const push = styleAppPage(example('push-ups').pages.main!, example('push-ups').state)
  const [title, count, hints] = push.page.containers
  assert.deepEqual([title!.x, title!.y, push.tones!.title], [GRID.left, lineY(0), TONE.dim])
  // Three hint lines end on line 9; the big number gets the rest of the body, full width.
  assert.equal(hints!.y, lineY(7))
  assert.equal(push.tones![hints!.id], TONE.faint)
  assert.deepEqual([count!.x, count!.y, count!.w], [GRID.left, lineY(2), GRID.right - GRID.left])
  assert.equal(count!.y! + count!.h!, lineY(7))
  assert.equal(push.tones![count!.id], TONE.strong)
  assert.equal(push.padding, 0)

  // A countdown is drawn as a ring (TIMER_RING), so it gets the spare room, enough for the ring.
  const rest = styleAppPage(example('rest-timer').pages.main!, example('rest-timer').state)
  const [, time, sets] = rest.page.containers
  assert.equal(time!.y, lineY(2))
  assert.ok(time!.h! >= GRID.pitch * 4, `${time!.h}`)
  assert.ok(sets!.y! >= time!.y! + time!.h!)

  // A title with only a gesture line under it: that line is the content, not a faint footer.
  const intervals = styleAppPage(example('intervals').pages.ready!)
  assert.equal(intervals.tones![intervals.page.containers[1]!.id], TONE.strong)
})

test('a list page without a layout puts the list in the body like host lists', () => {
  const page: Page = {
    containers: [
      { id: 'head', type: 'text', text: 'PACKING: {items.left} left   Menu: tap, then hold' },
      { id: 'items', type: 'list', itemsFrom: 'items', ticks: true, input: true },
    ],
  }
  const s = styleAppPage(page)
  const [head, list] = s.page.containers
  assert.equal(s.tones!.head, TONE.dim)
  assert.equal(head!.y, lineY(0))
  assert.deepEqual([list!.x, list!.w], [LIST_X, LIST_W])
  assert.ok(list!.y! >= head!.y! + head!.h!)
  assert.ok(list!.y! + list!.h! <= LIMITS.screenHeight)
})

test('a lone number first is the content, not the title', () => {
  const page: Page = { containers: [{ id: 'n', type: 'text', text: '{count}', input: true }, { id: 'h', type: 'text', text: 'Tap +1   Swipe down: reset' }] }
  const s = styleAppPage(page)
  assert.equal(s.tones!.n, TONE.strong)
  assert.equal(s.tones!.h, TONE.faint)
  assert.ok(s.page.containers[0]!.h! > GRID.pitch * 3)
})

test('a page with more lines than the card holds falls back to unchanged', () => {
  const long = 'x'.repeat(LIMITS.textChars)
  const page: Page = { containers: [{ id: 't', type: 'text', text: 'TOO MUCH' }, { id: 'a', type: 'text', text: long, input: true }] }
  assert.equal(styleAppPage(page).page, page)
})

// ---- through the real app screen and display -------------------------------------

function fakeBridge() {
  const calls: string[] = []
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => (calls.push('create'), 0 as never),
    rebuildPageContainer: async () => (calls.push('rebuild'), true),
    textContainerUpgrade: async () => (calls.push('upgrade'), true),
    updateImageRawData: async () => (calls.push('image'), ImageRawDataUpdateResult.success),
  }
  return { calls, display: createDisplay(bridge, e => assert.fail(e)) }
}

function openSaved(t: TestContext, key: string): { f: Fake; app: AppScreen } {
  const f = fakeHost({ saved: [example(key)] })
  t.after(() => f.done())
  f.send(tap())
  f.send(tap(0, 'mine'))
  return { f, app: f.host.nav.top as AppScreen }
}

test('push-ups: +1 keeps the styled page and its big digits, and is an image write, not a rebuild', async t => {
  const { f, app } = openSaved(t, 'push-ups')
  const { calls, display } = fakeBridge()
  const first = app.view()
  assert.ok(first.tones && (first as View).app)
  await display.show(first)
  // The new tile draws in over three frames; a +1 is then one write.
  assert.deepEqual(calls, ['create', 'image', 'image', 'image'])
  f.send(tap())
  await f.settle()
  const next = app.view()
  assert.equal(next.page, first.page)
  await display.show(next)
  assert.deepEqual(calls, ['create', 'image', 'image', 'image', 'image'])
})

test('rest timer: a countdown tick is one ring write on the styled page, never a rebuild', async t => {
  const { f, app } = openSaved(t, 'rest-timer')
  const { calls, display } = fakeBridge()
  f.send(tap()) // starts the 30 s countdown
  await f.settle()
  const before = app.view()
  assert.equal(before.state!.left, 30)
  await display.show(before)
  // One tick's effect (the fake host's now() does not follow the fake clock, so set it as tick does).
  app.session.state.left = 29
  const after = app.view()
  assert.equal(after.page, before.page)
  await display.show(after)
  assert.deepEqual(calls, ['create', 'image', 'image', 'image', 'image'])
  // Review #150 point 5: 20 more ticks (20 seconds) are 20 image writes, one each, never a draw-in
  // again and never a rebuild or a text write.
  for (let left = 28; left >= 9; left--) {
    app.session.state.left = left
    await display.show(app.view())
  }
  assert.equal(calls.length, 5 + 20)
  assert.ok(calls.slice(5).every(c => c === 'image'), calls.slice(5).join(' '))
})

test('the phone lens draws the styled boxes the glasses get', t => {
  const { app } = openSaved(t, 'carbonara')
  const v = app.view()
  const boxes = lensBoxes(v)
  for (const c of v.page.containers) assert.ok(boxes.some(b => b.x === c.x && b.y === c.y && b.w === c.w && b.h === c.h), c.id)
})

test('a block that shows a long text value gets room for it, also above a number', () => {
  const t = (id: string, text: string) => ({ id, type: 'text', text }) as Container
  const step = 'Boil the pasta in salted water for ten minutes then drain it and keep a cup of the water for later'
  const state = { n: 1, step, secs: 600, answer: step }
  const pages: Page[] = [
    { containers: [t('title', 'Cooking'), t('step', 'Step {n}: {step}'), t('timer', '{secs}'), t('hint', 'Tap: next   Swipe: back')], countdown: { key: 'secs' } },
    { containers: [t('result', 'Result: {answer}'), t('more', 'Tap: ask again')] },
    { containers: [t('title', 'Quiz'), t('result', 'Result: {answer}'), t('count', '{n}'), t('hint', 'Tap: next')] },
    // A lone text value under a lone number: the number must not take all the room.
    { containers: [t('title', 'Ask'), t('count', '{n}'), t('result', '{answer}'), t('hint', 'Tap: ask')] },
  ]
  for (const page of pages) {
    const s = styleAppPage(page, state)
    assert.notEqual(s.page, page)
    for (const c of s.page.containers) {
      if (c.type !== 'text' || !/\{(step|answer)\}/.test(c.text)) continue
      assert.notEqual(s.tones![c.id], TONE.dim, `${c.id} is not a title`)
      const lines = Math.floor(c.h! / GRID.pitch)
      assert.ok(lines >= VALUE_MIN_LINES, `${c.id}: ${lines} lines`)
      assert.ok(lines >= templateLines(fill(c.text, state)), `${c.id}: ${lines} lines for the filled text`)
    }
  }
})
