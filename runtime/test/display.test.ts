// Drawing: one failed draw must not freeze the display.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ImageRawDataUpdateResult } from '@evenrealities/even_hub_sdk'
import type { Page } from '@appmaker/shared'
import { createDisplay, type DrawBridge } from '../src/host/display.ts'

const page = (id: string): Page => ({ containers: [{ id, type: 'text', text: id, input: true }] })
// Not the whole text, so it stays text: a lone '{count}' is drawn as big digits (big-numbers.test.ts).
const counter: Page = { containers: [{ id: 'n', type: 'text', text: 'Count: {count}', input: true }] }

function fakeBridge() {
  const calls: string[] = []
  const plan = { create: [] as number[], rebuild: [] as Array<'ok' | 'false' | 'reject'>, upgrade: [] as boolean[] }
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => {
      calls.push('create')
      return (plan.create.shift() ?? 0) as never
    },
    rebuildPageContainer: async () => {
      calls.push('rebuild')
      const next = plan.rebuild.shift() ?? 'ok'
      if (next === 'reject') throw new Error('ble down')
      return next === 'ok'
    },
    textContainerUpgrade: async () => {
      calls.push('upgrade')
      return plan.upgrade.shift() ?? true
    },
    updateImageRawData: async () => (calls.push('image'), ImageRawDataUpdateResult.success),
  }
  const reports: string[] = []
  const display = createDisplay(bridge, text => void reports.push(text))
  return { display, calls, plan, reports }
}

test('a draw that throws is reported and the next draw still reaches the bridge', async () => {
  const { display, calls, plan, reports } = fakeBridge()
  await display.show({ page: page('a') })
  plan.rebuild = ['reject']
  await display.show({ page: page('b') })
  assert.equal(reports.length, 1)
  assert.match(reports[0]!, /ble down/)
  await display.show({ page: page('c') })
  assert.deepEqual(calls, ['create', 'rebuild', 'rebuild'])
})

test('a rebuild the glasses refuse (false) is reported', async () => {
  const { display, plan, reports } = fakeBridge()
  await display.show({ page: page('a') })
  plan.rebuild = ['false']
  await display.show({ page: page('b') })
  assert.equal(reports.length, 1)
  assert.match(reports[0]!, /rebuildPageContainer/)
})

test('after a failed draw the next draw of the same page is a full rebuild, not a text update', async () => {
  const { display, calls, plan } = fakeBridge()
  await display.show({ page: counter, state: { count: 1 } })
  plan.upgrade = [false] // the text update is refused, then the rebuild it falls back to throws
  plan.rebuild = ['reject']
  await display.show({ page: counter, state: { count: 2 } })
  assert.deepEqual(calls, ['create', 'upgrade', 'rebuild'])
  await display.show({ page: counter, state: { count: 3 } })
  assert.deepEqual(calls, ['create', 'upgrade', 'rebuild', 'rebuild'])
})

test('a text-only change of the same page still uses a text update when nothing failed', async () => {
  const { display, calls } = fakeBridge()
  await display.show({ page: counter, state: { count: 1 } })
  await display.show({ page: counter, state: { count: 2 } })
  assert.deepEqual(calls, ['create', 'upgrade'])
})

test('after a WebView reload the refused startup page falls back to a rebuild', async () => {
  // Seen in the simulator: after a reload createStartUpPageContainer returns 1 every time.
  const { display, calls, plan, reports } = fakeBridge()
  plan.create = [1]
  await display.show({ page: page('a') })
  assert.deepEqual(calls, ['create', 'rebuild'])
  assert.equal(reports.length, 0)
  await display.show({ page: page('b') })
  assert.deepEqual(calls, ['create', 'rebuild', 'rebuild'], 'later draws rebuild, they do not try to create again')
})

test('a refused startup page whose rebuild also fails is reported, and the next draw tries again', async () => {
  const { display, calls, plan, reports } = fakeBridge()
  plan.create = [1, 0]
  plan.rebuild = ['false']
  await display.show({ page: page('a') })
  assert.equal(reports.length, 1)
  assert.match(reports[0]!, /createStartUpPageContainer failed: 1/)
  await display.show({ page: page('a') })
  assert.deepEqual(calls, ['create', 'rebuild', 'create'])
})

test('a brightness-only change of the same page reaches the glasses as a text update with textColor', async () => {
  const sent: unknown[] = []
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => 0 as never,
    rebuildPageContainer: async () => true,
    textContainerUpgrade: async u => {
      sent.push(JSON.parse(JSON.stringify(u)))
      return true
    },
    updateImageRawData: async () => ImageRawDataUpdateResult.success,
  }
  const display = createDisplay(bridge, () => {})
  const p = page('a')
  await display.show({ page: p, tones: { a: 2 } })
  await display.show({ page: p, tones: { a: 4 } })
  assert.equal(sent.length, 1)
  assert.equal((sent[0] as { textColor?: number }).textColor, 4)
})

test('a text update on a page without tones sends no textColor', async () => {
  const sent: unknown[] = []
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => 0 as never,
    rebuildPageContainer: async () => true,
    textContainerUpgrade: async u => {
      sent.push(JSON.stringify(u))
      return true
    },
    updateImageRawData: async () => ImageRawDataUpdateResult.success,
  }
  const display = createDisplay(bridge, () => {})
  await display.show({ page: counter, state: { count: 1 } })
  await display.show({ page: counter, state: { count: 2 } })
  assert.equal(sent.length, 1)
  assert.ok(!String(sent[0]).includes('textColor'))
})

test('update: a frame is one in-place text write that keeps the tone, and a stale frame is dropped', async () => {
  const sent: string[] = []
  const bridge: DrawBridge = {
    createStartUpPageContainer: async () => 0 as never,
    rebuildPageContainer: async () => (sent.push('rebuild'), true),
    textContainerUpgrade: async u => (sent.push(JSON.stringify(u)), true),
    updateImageRawData: async () => ImageRawDataUpdateResult.success,
  }
  const display = createDisplay(bridge, () => {})
  const a = page('a')
  await display.show({ page: a, tones: { a: 2 } })
  assert.equal(await display.update(a, 'a', 'a ·'), true)
  assert.equal(sent.length, 1)
  assert.match(sent[0]!, /"content":"a ·"/)
  assert.match(sent[0]!, /"textColor":2/)
  // A frame queued before a newer screen still runs first; one queued after it is dropped.
  const b = page('b')
  void display.show({ page: b })
  assert.equal(await display.update(a, 'a', 'a ··'), false)
  assert.deepEqual(sent.slice(1), ['rebuild'])
  // Back to the same page object after a frame: the page's own text goes back in place.
  await display.show({ page: a, tones: { a: 2 } })
  await display.update(a, 'a', 'a ···')
  await display.show({ page: a, tones: { a: 2 } })
  assert.match(sent.at(-1)!, /"content":"a"/)
})
