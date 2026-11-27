// Measurement page for the simulator (loaded by scripts/measure-redraw.ts, never shipped).
// Draws a countdown-style page (a clock text and a list), then times N text changes done with
// textContainerUpgrade and N done with rebuildPageContainer. For each method it also checks
// whether the list selection survives: the script swipes down once (moving the selection to
// row 1), then taps before and after the changes. A tap makes the list report its selected row;
// the protocol leaves out row 0, which reads as "no index" and is treated as row 0.

import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import type { Page } from '@appmaker/shared'
import { formatResult, formatStep, MEASURE_DONE, type Method } from './measure-log.ts'
import { renderPage } from './render.ts'

const N = 30
const SWIPE_MS = 1200
const bridge = await waitForEvenAppBridge()

// Same shape as a timer app: a clock that changes every tick and a list that must stay put.
const page: Page = {
  containers: [
    { id: 'clock', type: 'text', text: '{clock}' },
    { id: 'items', type: 'list', items: ['one', 'two', 'three', 'four'], input: true },
  ],
}

const clockText = (i: number) => `${String(Math.floor((600 - i) / 60)).padStart(2, '0')}:${String((600 - i) % 60).padStart(2, '0')}`

function payloadFor(clock: string) {
  // Big numbers off: this page times text updates, and "10:00" would otherwise become a tile.
  const r = renderPage(page, { clock }, [], { big: { numbers: false, countdown: false } })
  return { containerTotalNum: r.containerTotalNum, textObject: r.textObject, listObject: r.listObject }
}

// ---- list events: the next one resolves a waiter with the selected row -------------------

let waiter: ((index: number) => void) | null = null
bridge.onEvenHubEvent((event: EvenHubEvent) => {
  console.log(`MEASURE_EVENT ${JSON.stringify(event)}`)
  const l = event.listEvent
  if (!l || !waiter) return
  const w = waiter
  waiter = null
  w(l.currentSelectItemIndex ?? 0)
})

/** Asks the script for an input (by logging a step line) and returns the row the list reports. */
function probeSelection(method: Method, step: 'probe_before' | 'probe_after'): Promise<number | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      waiter = null
      resolve(null)
    }, 10_000)
    waiter = i => {
      clearTimeout(timer)
      resolve(i)
    }
    console.log(formatStep({ method, step }))
  })
}

// ---- the measurement ----------------------------------------------------------------------

let created = false
async function drawFresh() {
  const payload = payloadFor(clockText(0))
  if (!created) {
    const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(payload))
    if (result !== 0) throw new Error(`createStartUpPageContainer failed: ${result}`)
    created = true
  } else {
    await bridge.rebuildPageContainer(new RebuildPageContainer(payload))
  }
}

async function timeChange(method: Method, i: number): Promise<number> {
  const clock = clockText(i)
  if (method === 'upgrade') {
    const t0 = performance.now()
    const ok = await bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: 1, containerName: 'clock', content: clock }))
    const ms = performance.now() - t0
    if (!ok) throw new Error(`textContainerUpgrade refused change ${i}`)
    return ms
  }
  // Building the payload is not part of the timing, only the awaited bridge call.
  const payload = payloadFor(clock)
  const t0 = performance.now()
  await bridge.rebuildPageContainer(new RebuildPageContainer(payload))
  return performance.now() - t0
}

async function measure(method: Method) {
  await drawFresh() // selection back on row 0
  console.log(formatStep({ method, step: 'down' }))
  await new Promise(r => setTimeout(r, SWIPE_MS)) // a swipe sends no event, so wait for it to land
  const selBefore = await probeSelection(method, 'probe_before')
  await new Promise(r => setTimeout(r, 300))
  const ms: number[] = []
  for (let i = 1; i <= N; i++) ms.push(await timeChange(method, i))
  const selAfter = await probeSelection(method, 'probe_after')
  console.log(formatResult({ method, ms, selBefore, selAfter }))
}

try {
  await measure('upgrade')
  await measure('rebuild')
  console.log(MEASURE_DONE)
} catch (e) {
  console.error(`MEASURE failed: ${(e as Error).message}`)
}
