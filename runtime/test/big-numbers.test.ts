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
import { MAX_SIZE, MIN_SIZE, numberBytes, SWITCHES } from '../src/host/pixel/numbers.ts'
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
  assert.deepEqual(SWITCHES, { numbers: true, countdown: false })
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
  assert.deepEqual(calls, ['create', 'image 4'])
  await display.show({ page: pushUps, state: { count: 1, status: '' } })
  assert.deepEqual(calls, ['create', 'image 4', 'image 4'])
  // The same number again sends nothing; a text change elsewhere sends only that text.
  await display.show({ page: pushUps, state: { count: 1, status: 'Saved' } })
  assert.deepEqual(calls.slice(3), ['text hint'])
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

test('display: a refused tile write is reported and the next draw rebuilds and resends it', async () => {
  const calls: string[] = []
  const results = [ImageRawDataUpdateResult.sendFailed, ImageRawDataUpdateResult.success]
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
  await display.show({ page: pushUps, state: { count: 1, status: '' } })
  assert.deepEqual(calls, ['create', 'image', 'rebuild', 'image'])
})

test('a big zero is a plain box: no slash through its middle', () => {
  const b = { containerID: 9, containerName: 'big9', x: 0, y: 0, w: 60, h: 60, text: '0', size: 42 }
  const bytes = numberBytes(b)
  // The tile centre is inside the zero; the slashed 0 lights it, the plain box does not.
  assert.equal(bytes[30 * 60 + 30], 0)
  assert.ok(bytes.some(v => v > 0))
})
