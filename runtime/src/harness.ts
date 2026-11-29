// Test page for the simulator (loaded by scripts/sim-check.ts, never shipped).
// Walks every valid spec through the real renderer and engine with a fake Io, so no
// server is needed. Tap, swipe up and swipe down run the page's actions as in main.ts;
// double tap moves on to the next spec. State is reported as HARNESS lines on the console.

import {
  CreateStartUpPageContainer,
  ImageRawDataUpdate,
  OsEventTypeList,
  RebuildPageContainer,
  waitForEvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import { EXAMPLES, tickText, validateSpec, type AppSpec, type Gesture, type Page, type StateValue } from '@appmaker/shared'
import tally from '../../server/eval/results/latest.json'
import { newSession, runActions, type Io, type Session } from './engine.ts'
import { formatHarnessLine, HARNESS_DONE } from './harness-log.ts'
import { bigNumbers, DRAW_IN, numberBytes, specFacts, SWITCHES } from './host/pixel/numbers.ts'
import { applyGraphs, graphsFlag, LOOK } from './host/look.ts'
import { styleAppPage } from './host/app-style.ts'
import { isPlaceholder, renderPage } from './render.ts'

const bridge = await waitForEvenAppBridge()

// ---- specs ----------------------------------------------------------------------

interface Entry {
  id: string
  spec: AppSpec
}

function loadSpecs(): Entry[] {
  const raw: { id: string; input: unknown }[] = [
    ...Object.entries(EXAMPLES).map(([k, input]) => ({ id: `example-${k}`, input })),
    ...(tally.rows as { n: number; kind: string; spec?: unknown }[])
      .filter(r => r.kind === 'spec' && r.spec)
      .map(r => ({ id: `tally-${r.n}`, input: r.spec })),
  ]
  const out: Entry[] = []
  for (const { id, input } of raw) {
    const r = validateSpec(input)
    if (r.ok) out.push({ id, spec: r.spec })
    else console.warn(`HARNESS skip ${id}: ${r.errors.join('; ')}`)
  }
  return out
}

// ?graphs=static or ?graphs=off, as main.ts reads it.
applyGraphs(graphsFlag(location.search))
const entries = loadSpecs()

// ---- fake Io: deterministic, no network -------------------------------------------

const io: Io = {
  ask: async () => 'harness answer',
  call: async () => ({ ok: true, text: 'harness ok' }),
  confirm: async () => true,
  listen: async () => 'milk',
  random: () => 0,
  changed: () => void redraw(),
}

// ---- drawing (same bridge calls as main.ts, minus the text-only shortcut) ---------

let created = false
let drawing: Promise<unknown> = Promise.resolve()

function draw(page: Page, state: Record<string, StateValue>, then?: () => void) {
  // Drawn as the app draws a made app: the card style (host/app-style.ts), then the tiles over it.
  const styled = styleAppPage(page, session?.spec.state ?? {})
  const facts = session ? specFacts(session.spec) : undefined
  let r = renderPage(styled.page, state, [], { tones: styled.tones, padding: styled.padding, facts })
  if (styled.tones) {
    const big = bigNumbers(styled.page, state, r, SWITCHES, facts)
    if (big) r = { ...r, ...big }
  }
  const payload = {
    containerTotalNum: r.containerTotalNum,
    textObject: r.textObject.length ? r.textObject : undefined,
    listObject: r.listObject.length ? r.listObject : undefined,
    menuObject: r.menuObject,
    ...(r.imageObject ? { imageObject: r.imageObject } : {}),
  }
  drawing = drawing
    .then(async () => {
      if (!created) {
        const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(payload))
        created = result === 0
        if (!created) console.error(`HARNESS createStartUpPageContainer failed: ${result}`)
      } else {
        await bridge.rebuildPageContainer(new RebuildPageContainer(payload))
      }
      // Big numbers (host/pixel/numbers.ts): every tile is written after the page draws.
      for (const b of r.bigNumbers ?? [])
        for (const f of LOOK.animate ? DRAW_IN : [1])
          await bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: b.containerID, containerName: b.containerName, imageData: numberBytes(b, f) }))
      then?.()
    })
    .catch(e => console.error(`HARNESS draw failed: ${(e as Error).message}`))
  return drawing
}

// ---- walking the specs ----------------------------------------------------------------

let index = 0
let session: Session | null = null
let finished = false

function load(i: number) {
  index = i
  session = newSession(entries[i]!.spec)
  void redraw()
}

function redraw() {
  if (finished || !session) return
  const s = session
  const page = s.spec.pages[s.page]!
  const id = entries[index]!.id
  return draw(page, s.state, () => console.log(formatHarnessLine({ spec: id, page: s.page, index: index + 1, total: entries.length })))
}

async function run(actions: Parameters<typeof runActions>[1], extra?: Record<string, StateValue>) {
  try {
    await runActions(session!, actions, io, extra)
  } catch (e) {
    console.error(`HARNESS action failed in ${entries[index]!.id}: ${(e as Error).message}`)
  }
  void redraw()
}

function advance() {
  if (index + 1 < entries.length) return load(index + 1)
  finished = true
  void draw({ containers: [{ id: 'done', type: 'text', text: 'All specs done', input: true }] }, {}, () => console.log(HARNESS_DONE))
}

// ---- input: same gesture mapping as main.ts ---------------------------------------------

const typeOf = (env?: { eventType?: OsEventTypeList }) => (env ? (env.eventType ?? OsEventTypeList.CLICK_EVENT) : null)

const GESTURE_OF: Partial<Record<OsEventTypeList, Gesture>> = {
  [OsEventTypeList.CLICK_EVENT]: 'tap',
  [OsEventTypeList.SCROLL_TOP_EVENT]: 'swipe_up',
  [OsEventTypeList.SCROLL_BOTTOM_EVENT]: 'swipe_down',
}

function onEvent(event: EvenHubEvent) {
  if (event.audioEvent || finished || !session) return

  const menuId = event.menuItemClickEvent?.itemID
  if (menuId !== undefined) {
    const page = session.spec.pages[session.page]!
    return void run(page.menu?.[menuId - 1]?.do)
  }

  const type = typeOf(event.listEvent) ?? typeOf(event.textEvent) ?? typeOf(event.sysEvent)
  if (type === null) return
  if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) return advance()

  const gesture = GESTURE_OF[type]
  if (!gesture) return
  const page = session.spec.pages[session.page]!
  const list = event.listEvent
  if (list && gesture === 'tap') {
    const c = page.containers.find(c => c.id === list.containerName && c.type === 'list')
    if (c?.type === 'list' && c.onSelect) {
      if (isPlaceholder(c, session.state)) return
      const i = list.currentSelectItemIndex ?? 0
      const stored = c.itemsFrom === undefined ? undefined : session.state[c.itemsFrom]
      const item = Array.isArray(stored) ? tickText(stored[i] ?? '') : (list.currentSelectItemName ?? c.items?.[i] ?? '')
      return void run(c.onSelect, { index: i, item })
    }
  }
  void run(page.on?.[gesture])
}

bridge.onEvenHubEvent(onEvent)
window.addEventListener('error', e => console.error(`HARNESS uncaught: ${e.message}`))
window.addEventListener('unhandledrejection', e => console.error(`HARNESS unhandled: ${String(e.reason)}`))

// ?start=example-rest-timer opens that spec first (for screenshots of one app).
const start = Math.max(0, entries.findIndex(e => e.id === new URLSearchParams(location.search).get('start')))
if (entries.length === 0) console.error('HARNESS no valid specs')
else load(start)
