// Big numbers: a text container that shows only one number is drawn as big pixel digits in an
// image tile, with no change to the spec. Switched off, every page renders exactly as before.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ImageRawDataUpdateResult,
  RebuildPageContainer,
  validateEvenHubPageContainer,
  validateEvenHubPageContainerZOrder,
  type ImageRawDataUpdate,
} from '@evenrealities/even_hub_sdk'
import { EXAMPLES, validateSpec, type AppSpec, type Page } from '@appmaker/shared'
import { renderPage, textOnlyChanges } from '../src/render.ts'
import { createDisplay, type DrawBridge } from '../src/host/display.ts'
import { MAX_SIZE, MIN_SIZE, numberBytes, specFacts, SWITCHES } from '../src/host/pixel/numbers.ts'
import { renderCases } from './render-cases.ts'

const ON = { numbers: true, countdown: false }
const OFF = { numbers: false, countdown: false }
const example = (name: string): Page => {
  const r = validateSpec(EXAMPLES[name])
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return (r.spec as AppSpec).pages.main!
}
const pushUps = example('push-ups')
const restTimer = example('rest-timer')
const one = (text: string): Page => ({ containers: [{ id: 'n', type: 'text', text, input: true }] })

test('the app ships with big numbers on and big countdowns off', () => {
  assert.deepEqual(SWITCHES, { numbers: true, countdown: false, timerRing: true, scoreboard: true })
})

test('{count} = 24 becomes an image tile over an empty text container that keeps the input', () => {
  const r = renderPage(pushUps, { count: 24, status: '' }, [], { big: ON })
  const count = r.textObject.find(t => t.containerName === 'count')!
  assert.equal(count.content, ' ')
  assert.equal(count.isEventCapture, 1)
  assert.equal(count.containerID, 2)
  assert.equal(r.containerTotalNum, 4)
  assert.equal(r.imageObject?.length, 1)
  const img = r.imageObject![0]!
  assert.equal(img.containerID, 4)
  assert.ok(img.containerName!.length <= 16)
  // Centred in the count box (0, 96, 576 x 96), inside one tile.
  assert.ok(img.width! <= 288 && img.height! <= 144 && img.width! % 8 === 0)
  assert.equal(img.xPosition! + img.width! / 2, 288)
  assert.ok(img.yPosition! >= 96 && img.yPosition! + img.height! <= 192)
  const big = r.bigNumbers![0]!
  assert.equal(big.text, '24')
  assert.ok(big.size >= MIN_SIZE && big.size <= MAX_SIZE)
  // The other containers are untouched.
  assert.equal(r.textObject.find(t => t.containerName === 'title')!.content, 'PUSH-UPS')
})

test("the SDK's own page checks accept the text container with the tile over it", () => {
  const r = renderPage(pushUps, { count: 24, status: '' }, [], { big: ON })
  const payload = new RebuildPageContainer({ containerTotalNum: r.containerTotalNum, textObject: r.textObject, imageObject: r.imageObject, menuObject: r.menuObject })
  assert.deepEqual(validateEvenHubPageContainer(payload), { valid: true })
  assert.deepEqual(validateEvenHubPageContainerZOrder(payload), { valid: true })
})

test('the tile bytes are one grey byte per pixel, bright digits on black', () => {
  const big = renderPage(pushUps, { count: 24, status: '' }, [], { big: ON }).bigNumbers![0]!
  const bytes = numberBytes(big)
  assert.equal(bytes.length, big.w * big.h)
  assert.ok(bytes.some(b => b === 255))
  assert.ok(bytes.every(b => b === 0 || b === 255))
  // Square pixel blocks, no wider than MAX_SCALE: the font at the box's own scale gave 19 px strokes.
  assert.equal(big.size % 7, 0)
  let widest = 0
  for (let y = 0; y < big.h; y++) {
    let run = 0
    for (let x = 0; x < big.w; x++) (run = bytes[y * big.w + x]! ? run + 1 : 0), (widest = Math.max(widest, run))
  }
  // A run can join blocks inside one glyph (a top bar is 5 blocks), never more than one glyph wide.
  assert.ok(widest <= 5 * (big.size / 7), `run ${widest} px at ${big.size} px`)
})

test('{left:mmss} is drawn big only when big countdowns are on', () => {
  const state = { left: 30, sets: 0 }
  assert.equal(renderPage(restTimer, state, [], { big: ON }).imageObject, undefined)
  const r = renderPage(restTimer, state, [], { big: { numbers: true, countdown: true } })
  assert.equal(r.bigNumbers?.[0]?.text, '0:30')
  assert.equal(r.textObject.find(t => t.containerName === 'time')!.content, ' ')
  // A {key:mmss} that is not the page's countdown is drawn big with the switch off too.
  assert.equal(renderPage(one('{left:mmss}'), { left: 90 }, [], { big: ON }).bigNumbers?.[0]?.text, '1:30')
})

test('only a whole-text number qualifies', () => {
  const none = (page: Page, state: Record<string, string | number>) =>
    assert.equal(renderPage(page, state, [], { big: ON }).imageObject, undefined)
  none(one('Count: {count}'), { count: 24 })
  none(one('{status}'), { status: 'Saved' })
  none(one('{name}'), { name: '12 apples' })
  none(one('{x}'), { x: 2.5 })
  none(one('24'), {}) // no reference
  none(one('{count}'), {}) // unknown key stays "{count}"
  // Too small a box for MIN_SIZE digits.
  none({ containers: [{ id: 'n', type: 'text', text: '{count}', input: true, x: 0, y: 0, w: 200, h: 24 }] }, { count: 5 })
  assert.equal(renderPage(one('  {count} '), { count: -3 }, [], { big: ON }).bigNumbers?.[0]?.text, '-3')
})

test('host screens (they pass tones) never get big numbers', () => {
  assert.equal(renderPage(one('{count}'), { count: 3 }, [], { tones: { n: 4 }, big: ON }).imageObject, undefined)
})

test('at most 4 big numbers on a page', () => {
  const page: Page = { containers: ['a', 'b', 'c', 'd', 'e'].map(k => ({ id: k, type: 'text' as const, text: `{${k}}` })) }
  const r = renderPage(page, { a: 1, b: 2, c: 3, d: 4, e: 5 }, [], { big: ON })
  assert.equal(r.imageObject?.length, 4)
  assert.equal(r.textObject.find(t => t.containerName === 'e')!.content, '5')
  assert.deepEqual(r.imageObject!.map(i => i.containerID), [6, 7, 8, 9])
})

test('switched off, every example renders exactly as it did before big numbers', () => {
  const before = JSON.parse(readFileSync(new URL('./fixtures/render-before-big-numbers.json', import.meta.url), 'utf8'))
  const cases = renderCases()
  assert.equal(cases.length, Object.keys(before).length)
  for (const c of cases) {
    const now = JSON.parse(JSON.stringify(renderPage(c.page, c.state, c.hostMenu, { big: OFF })))
    assert.deepEqual(now, before[c.name], c.name)
  }
})

test('a number change is an image-only update: no text change, no rebuild', () => {
  const a = renderPage(pushUps, { count: 24, status: '' }, [], { big: ON })
  const b = renderPage(pushUps, { count: 25, status: '' }, [], { big: ON })
  assert.deepEqual(textOnlyChanges(a, b), [])
  assert.equal(b.bigNumbers![0]!.text, '25')
  // 9 to 10 keeps the same tile: its place and size come from the box, not the digits.
  const c = renderPage(pushUps, { count: 9, status: '' }, [], { big: ON })
  const d = renderPage(pushUps, { count: 10, status: '' }, [], { big: ON })
  assert.deepEqual(textOnlyChanges(c, d), [])
  // From a number to a word the page shape changes, so it rebuilds.
  const e = renderPage(one('{v}'), { v: 3 }, [], { big: ON })
  assert.equal(textOnlyChanges(e, renderPage(one('{v}'), { v: 'done' }, [], { big: ON })), null)
})

function imageBridge() {
  const calls: string[] = []
  // Image writes wait until go(), like a slow Bluetooth write.
  let open = false
  const waiting: Array<() => void> = []
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => (calls.push('create'), 0 as never),
    rebuildPageContainer: async () => (calls.push('rebuild'), true),
    textContainerUpgrade: async u => (calls.push(`text ${u.containerName}`), true),
    updateImageRawData: async (u: ImageRawDataUpdate) => {
      calls.push(`image ${u.containerID}`)
      if (!open) await new Promise<void>(r => waiting.push(r))
      return ImageRawDataUpdateResult.success
    },
  }
  const go = () => {
    open = true
    waiting.splice(0).forEach(r => r())
  }
  return { bridge, calls, go }
}

test('display: a page draws, then sends its tile; a number change is one image write', async () => {
  const { bridge, calls, go } = imageBridge()
  go()
  const display = createDisplay(bridge, () => {})
  await display.show({ page: pushUps, state: { count: 0, status: '' } })
  // A new tile draws in over DRAW_IN's frames.
  assert.deepEqual(calls, ['create', 'image 4', 'image 4', 'image 4'])
  await display.show({ page: pushUps, state: { count: 1, status: '' } })
  assert.deepEqual(calls.length, 5)
  // The same number again sends nothing; a text change elsewhere sends only that text.
  await display.show({ page: pushUps, state: { count: 1, status: 'Saved' } })
  assert.deepEqual(calls.slice(5), ['text hint'])
})

test('display: fast taps do not pile up image writes, the newest number wins', async () => {
  const { bridge, calls, go } = imageBridge()
  const display = createDisplay(bridge, () => {})
  const first = display.show({ page: pushUps, state: { count: 0, status: '' } })
  await new Promise(r => setTimeout(r, 0)) // the page is drawn and its tile write is in flight
  assert.deepEqual(calls, ['create', 'image 4'])
  const taps = [1, 2, 3, 4, 5].map(n => display.show({ page: pushUps, state: { count: n, status: '' } }))
  go()
  await Promise.all([first, ...taps])
  // Five taps during one slow write: one more write, for the newest number.
  assert.deepEqual(calls, ['create', 'image 4', 'image 4'])
})

test('display: a pending tile write is dropped when the page changes', async () => {
  const { bridge, calls, go } = imageBridge()
  go()
  const display = createDisplay(bridge, () => {})
  const other: Page = one('Done')
  const a = display.show({ page: pushUps, state: { count: 7, status: '' } })
  const b = display.show({ page: other })
  await Promise.all([a, b])
  assert.deepEqual(calls, ['create', 'rebuild'])
})

test('display: a refused tile write is tried once more in one write, with no rebuild', async () => {
  const calls: string[] = []
  const results = [ImageRawDataUpdateResult.sendFailed, ...Array(3).fill(ImageRawDataUpdateResult.success)]
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => (calls.push('create'), 0 as never),
    rebuildPageContainer: async () => (calls.push('rebuild'), true),
    textContainerUpgrade: async () => (calls.push('text'), true),
    updateImageRawData: async () => (calls.push('image'), results.shift()!),
  }
  const reports: string[] = []
  const display = createDisplay(bridge, t => void reports.push(t))
  await display.show({ page: pushUps, state: { count: 1, status: '' } })
  assert.match(reports[0] ?? '', /updateImageRawData/)
  // The failed first frame is followed by one complete write, not a rebuild and a new draw-in.
  assert.deepEqual(calls, ['create', 'image', 'image'])
  await display.show({ page: pushUps, state: { count: 2, status: '' } })
  assert.deepEqual(calls, ['create', 'image', 'image', 'image'])
})

test('review #150 point 5: refused writes in a row turn the numbers into text, once, with no flicker loop', async () => {
  const calls: string[] = []
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => (calls.push('create'), 0 as never),
    rebuildPageContainer: async () => (calls.push('rebuild'), true),
    textContainerUpgrade: async u => (calls.push(`text ${u.content}`), true),
    updateImageRawData: async () => (calls.push('image'), ImageRawDataUpdateResult.sendFailed),
  }
  const display = createDisplay(bridge, () => {})
  await display.show({ page: pushUps, state: { count: 1, status: '' } })
  await new Promise(r => setTimeout(r, 0))
  await display.show({ page: pushUps, state: { count: 1, status: '' } })
  // Two refused writes, then one rebuild with the number as text.
  assert.deepEqual(calls, ['create', 'image', 'image', 'rebuild'])
  // Ten more taps: text updates only, never an image write or a rebuild again.
  for (let n = 2; n <= 11; n++) await display.show({ page: pushUps, state: { count: n, status: '' } })
  assert.equal(calls.filter(c => c === 'image' || c === 'rebuild').length, 3)
  assert.equal(calls.at(-1), 'text 11')
})

test('a countdown on its page is a ring that empties as the time runs out', () => {
  const sw = { numbers: true, countdown: false, timerRing: true }
  const page: Page = { containers: [{ id: 't', type: 'text', text: '{left:mmss}', input: true, x: 0, y: 40, w: 576, h: 140 }], countdown: { key: 'left' } }
  const at = (left: number) => renderPage(page, { left }, [], { big: sw }).bigNumbers![0]!
  const full = at(30), half = at(15)
  assert.deepEqual([full.art, half.art], [{ kind: 'timer', left: 1 }, { kind: 'timer', left: 0.5 }])
  assert.equal(full.w, full.h)
  assert.deepEqual([full.x, full.y, full.w], [half.x, half.y, half.w], 'the ring never moves')
  assert.notEqual(full.key, half.key)
  const lit = (b: typeof full, p = 1) => numberBytes(b, p).filter(v => v === 255).length
  assert.ok(lit(full) > lit(half), 'less time, less bright ring')
  assert.ok(lit(full, 0.35) < lit(full), 'the first draw-in frame draws less')
  // Restarted: a value above the last one is a new full length.
  assert.equal(at(30).art!.kind === 'timer' && (at(30).art as { left: number }).left, 1)
  // A ten-minute timer ("10:00", five characters) keeps its ring too, so none appears at 9:59.
  assert.equal(at(600).art?.kind, 'timer')
  assert.equal(at(599).art?.kind, 'timer')
})

/** A spec's facts with `state`, and an add on each of `raised` (numbers.ts specFacts). */
const factsOf = (state: Record<string, number>, raised: string[] = [], sets: Array<[string, number]> = []) =>
  specFacts({
    state,
    pages: { main: { containers: [], on: { tap: [...raised.map(key => ({ do: 'add' as const, key, by: 1 })), ...sets.map(([key, to]) => ({ do: 'set' as const, key, to }))] } } },
  })
/** Table tennis: two scores from 0, each raised by a gesture. */
const GAME = factsOf({ me: 0, sam: 0 }, ['me', 'sam'])

test('"Me {me} - {sam} Sam" is a scoreboard: names small, scores big, a bar under the leader', () => {
  const page: Page = { containers: [{ id: 's', type: 'text', text: 'Me {me}  -  {sam} Sam', input: true, x: 0, y: 40, w: 576, h: 160 }] }
  const r = renderPage(page, { me: 7, sam: 5 }, [], { big: SWITCHES, facts: GAME })
  const b = r.bigNumbers![0]!
  assert.deepEqual(b.art, { kind: 'score', a: '7', b: '5', nameA: 'ME', nameB: 'SAM' })
  assert.equal(r.textObject[0]!.content, ' ')
  // The leader's half has more lit pixels than the same score in a tie (its bar).
  const halves = (bb: typeof b) => {
    const bytes = numberBytes(bb)
    const lit = (left: boolean) => bytes.filter((v, i) => v === 255 && i % bb.w < bb.w / 2 === left).length
    return [lit(true), lit(false)] as const
  }
  const at = (me: number, sam: number) => halves(renderPage(page, { me, sam }, [], { big: SWITCHES, facts: GAME }).bigNumbers![0]!)
  const [lead7] = halves(b)
  const [tie7, tie7b] = at(7, 7)
  const [, trail7] = at(9, 7)
  assert.ok(lead7 > tie7, `${lead7} ${tie7}`)
  assert.equal(trail7, tie7b, 'no bar under the trailing score')
  // Text in a score key, or the switch off: it stays text.
  assert.equal(renderPage(page, { me: 'x', sam: 5 }, [], { big: SWITCHES, facts: GAME }).bigNumbers, undefined)
  assert.equal(renderPage(page, { me: 7, sam: 5 }, [], { big: { ...SWITCHES, scoreboard: false }, facts: GAME }).bigNumbers, undefined)
  // Words the scoreboard cannot draw keep the line as text, so nothing is lost: a long name, a
  // character the small font lacks, and a time ("{m}:{s}") that only looks like two numbers.
  const line = (text: string) => renderPage({ containers: [{ id: 's', type: 'text', text, input: true, x: 0, y: 40, w: 576, h: 160 }] }, { me: 7, sam: 5 }, [], { big: SWITCHES, facts: GAME }).bigNumbers
  assert.equal(line('Me {me} - {sam} Sam   Tap: me +1   Swipe: Sam +1'), undefined)
  assert.equal(line('Ich {me} - {sam} Jürgen'), undefined)
  assert.equal(line('{me}:{sam}'), undefined)
  assert.ok(line('{me} - {sam}'), 'names are optional')
})

test('a big zero is a plain box: no slash through its middle', () => {
  const b = { containerID: 9, containerName: 'big9', x: 0, y: 0, w: 60, h: 60, text: '0', size: 42, key: '0' }
  const bytes = numberBytes(b)
  // The tile centre is inside the zero; the slashed 0 lights it, the plain box does not.
  assert.equal(bytes[30 * 60 + 30], 0)
  assert.ok(bytes.some(v => v > 0))
})

test('review #150 point 1: a line with the countdown key is never a score tile (it would be rewritten every second)', () => {
  const page: Page = { containers: [{ id: 's', type: 'text', text: 'Rest {left} - {sets} sets', input: true, x: 0, y: 40, w: 576, h: 160 }], countdown: { key: 'left' } }
  const facts = factsOf({ left: 0, sets: 0 }, ['left', 'sets'])
  assert.equal(renderPage(page, { left: 25, sets: 2 }, [], { big: SWITCHES, facts }).bigNumbers, undefined)
  // The same line without the countdown is a score.
  assert.ok(renderPage({ containers: page.containers }, { left: 25, sets: 2 }, [], { big: SWITCHES, facts }).bigNumbers)
})

test('review #150 point 2: only a real score is a scoreboard ("Time {m}:{s}" and "Day {d} - {kg} kg" stay text)', () => {
  const line = (text: string, state: Record<string, number>, facts = factsOf({ m: 0, s: 0, d: 1, kg: 80, me: 0, sam: 0 }, ['m', 's', 'd', 'me', 'sam'])) =>
    renderPage({ containers: [{ id: 's', type: 'text', text, input: true, x: 0, y: 40, w: 576, h: 160 }] }, state, [], { big: SWITCHES, facts }).bigNumbers
  assert.equal(line('Time {m}:{s}', { m: 5, s: 3 }), undefined, 'a colon is a time')
  assert.equal(line('Time {m} - {s}', { m: 5, s: 3 }, factsOf({ m: 0, s: 0 }, [])), undefined, 'never raised by an add: not a score')
  assert.equal(line('Day {d} - {kg} kg', { d: 3, kg: 80 }), undefined, 'does not start at 0')
  assert.equal(line('Me {me} - {me} Me', { me: 3 }), undefined, 'one key twice')
  assert.ok(line('Me {me} - {sam} Sam', { me: 3, sam: 1 }))
  // No spec facts (a caller that does not know the spec): nothing is a score.
  assert.equal(renderPage({ containers: [{ id: 's', type: 'text', text: 'Me {me} - {sam} Sam', input: true, x: 0, y: 40, w: 576, h: 160 }] }, { me: 3, sam: 1 }, [], { big: SWITCHES }).bigNumbers, undefined)
})

test('review #150 point 3: the ring\'s full length comes from the spec, not from the first value seen', () => {
  const sw = { numbers: true, countdown: false, timerRing: true }
  const fresh = (): Page => ({ containers: [{ id: 't', type: 'text', text: '{left:mmss}', input: true, x: 0, y: 40, w: 576, h: 140 }], countdown: { key: 'left' } })
  const facts = factsOf({ left: 0 }, [], [['left', 30]])
  const left = (page: Page, v: number, f = facts) => (renderPage(page, { left: v }, [], { big: sw, facts: f }).bigNumbers![0]!.art as { left: number }).left
  // Reopened at 6 of 30: a fifth of the ring, not a full one.
  assert.equal(left(fresh(), 6), 0.2)
  // "+10 s" on 6 gives 16 of 30, not a new full ring.
  const page = fresh()
  left(page, 6)
  assert.ok(Math.abs(left(page, 16) - 16 / 30) < 1e-9)
  // The starting state counts as a start value too.
  assert.equal(left(fresh(), 15, factsOf({ left: 60 })), 0.25)
  // No start value in the spec: the guess from the values seen (the first value is a full ring).
  assert.equal(left(fresh(), 6, factsOf({ left: 0 })), 1)
  // Above every start value (+10 s on a full 30): the guess too, so the ring is full, never over.
  assert.equal(left(fresh(), 40), 1)
  // Counting down, the ring never fills up again: not when +10 s took 40 past the spec's 30, and not
  // when one key has two durations (4 and 8 minutes) and 8 minutes passes 4.
  const never = (from: number, to: number, f: typeof facts) => {
    const page = fresh()
    let prev = Infinity
    for (let v = from; v >= to; v--) {
      const share = left(page, v, f)
      assert.ok(share <= prev, `${v}: ${share} after ${prev}`)
      prev = share
    }
  }
  never(40, 29, facts)
  never(480, 239, factsOf({ left: 0 }, [], [['left', 240], ['left', 480]]))
})

test('review #150 point 5: leaving during a draw-in writes nothing more after the next page draws', async () => {
  const { bridge, calls, go } = imageBridge()
  const display = createDisplay(bridge, () => {})
  const first = display.show({ page: pushUps, state: { count: 7, status: '' } })
  await new Promise(r => setTimeout(r, 0)) // frame 1 of the draw-in is in flight
  assert.deepEqual(calls, ['create', 'image 4'])
  const leave = display.show({ page: one('Done') })
  go()
  await Promise.all([first, leave])
  assert.deepEqual(calls, ['create', 'image 4', 'rebuild'])
})

test('review #150 point 5: at most 4 tiles when numbers, a ring and scores compete for them', () => {
  const box = (id: string, text: string, y: number, x = 0) => ({ id, type: 'text' as const, text, x, y, w: 288, h: 70, ...(id === 'a' ? { input: true } : {}) })
  const page: Page = {
    containers: [
      box('a', '{left:mmss}', 0), box('b', 'Me {me} - {sam} Sam', 0, 288),
      box('c', '{n1}', 72), box('d', '{n2}', 72, 288), box('e', '{n3}', 144), box('f', '{n4}', 144, 288),
    ],
    countdown: { key: 'left' },
  }
  const facts = factsOf({ me: 0, sam: 0 }, ['me', 'sam'], [['left', 30]])
  const r = renderPage(page, { left: 20, me: 3, sam: 1, n1: 1, n2: 2, n3: 3, n4: 4 }, [], { big: SWITCHES, facts })
  assert.equal(r.bigNumbers!.length, 4)
  assert.equal(r.imageObject!.length, 4)
})
