// Drawing: one failed draw must not freeze the display.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Page } from '@appmaker/shared'
import { createDisplay, type DrawBridge } from '../src/host/display.ts'

const page = (id: string): Page => ({ containers: [{ id, type: 'text', text: id, input: true }] })
const counter: Page = { containers: [{ id: 'n', type: 'text', text: '{count}', input: true }] }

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
