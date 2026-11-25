// Glasses host app. Home shows a list of things to make; picking one asks the
// server for a spec, then the engine runs it. Double-tap goes back (or exits
// from home). Long press is reserved for voice (issue "Voice capture").

import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import { tickText, type Gesture, type Page, type StateValue } from '@appmaker/shared'
import { ask, call, generate, SERVER } from './api.ts'
import { newSession, runActions, tickCountdown, type Io, type Session } from './engine.ts'
import { isPlaceholder, renderPage, textOnlyChanges, type RenderedPage } from './render.ts'
import { setDetail, setStatus } from './phone.ts'
import { listen } from './voice.ts'

const bridge = await waitForEvenAppBridge()

// ---- host pages (not generated) -------------------------------------------

const DEMO_REQUESTS = [
  'Count my push-ups',
  'Shopping list by voice',
  '30 second rest timer',
  'Flip a coin',
  "Tell my group I'm late",
  'Carbonara step by step',
]

const homePage: Page = {
  containers: [
    { id: 'title', type: 'text', text: 'APP MAKER', x: 0, y: 0, w: 576, h: 48 },
    { id: 'requests', type: 'list', items: DEMO_REQUESTS, input: true, x: 0, y: 48, w: 576, h: 240 },
  ],
}
const messagePage = (text: string): Page => ({ containers: [{ id: 'msg', type: 'text', text, input: true }] })

// ---- drawing ----------------------------------------------------------------

let created = false
let drawing: Promise<unknown> = Promise.resolve()
/** The last thing sent to the glasses, to tell a text-only change from a real one. */
let last: { page: Page; rendered: RenderedPage } | null = null

/** Serialises writes to the glasses: the BLE queue cannot take overlapping rebuilds. */
function draw(page: Page, state: Record<string, StateValue> = {}) {
  const r: RenderedPage = renderPage(page, state)
  const payload = {
    containerTotalNum: r.containerTotalNum,
    textObject: r.textObject.length ? r.textObject : undefined,
    listObject: r.listObject.length ? r.listObject : undefined,
    menuObject: r.menuObject,
  }
  // Same page and only text changed (a countdown tick): update the text in place.
  // A rebuild would redraw everything and reset a list's selection.
  const changes = last && last.page === page && created ? textOnlyChanges(last.rendered, r) : null
  last = { page, rendered: r }
  drawing = drawing.then(async () => {
    if (changes) {
      let ok = true
      for (const t of changes)
        ok &&= await bridge.textContainerUpgrade(
          new TextContainerUpgrade({
            // No contentOffset / contentLength: the official minimal template replaces the
            // whole text this way, and a partial replace could leave old characters behind
            // when the new text is shorter (10:00 to 9:59).
            containerID: t.containerID,
            containerName: t.containerName,
            content: t.content,
          }),
        )
      if (ok) return
      // The glasses refused the update: fall back to a full rebuild.
    }
    if (!created) {
      const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(payload))
      created = result === 0
      if (!created) setStatus(`createStartUpPageContainer failed: ${result}`, true)
    } else {
      await bridge.rebuildPageContainer(new RebuildPageContainer(payload))
    }
  })
  return drawing
}

// ---- host state ---------------------------------------------------------------

type Mode =
  | { kind: 'home' }
  | { kind: 'busy' }
  | { kind: 'app'; session: Session }
  | { kind: 'listening'; session: Session }
  | { kind: 'confirm'; session: Session; answer: (yes: boolean) => void }

let mode: Mode = { kind: 'home' }

function redraw() {
  switch (mode.kind) {
    case 'home':
      return draw(homePage)
    case 'busy':
      return draw(messagePage('Making your app...'))
    case 'app':
      return draw(mode.session.spec.pages[mode.session.page]!, mode.session.state)
    case 'confirm':
    case 'listening':
      return // drawn by io.confirm / io.listen
  }
}

const io: Io = {
  ask,
  call,
  changed: () => void redraw(),
  random: Math.random,
  listen: async hint => {
    if (mode.kind !== 'app') return ''
    const session = mode.session
    mode = { kind: 'listening', session }
    void draw(messagePage(hint))
    try {
      return await listen(hint)
    } finally {
      mode = { kind: 'app', session }
    }
  },
  confirm: question =>
    new Promise<boolean>(resolve => {
      if (mode.kind !== 'app') return resolve(false)
      const session = mode.session
      mode = {
        kind: 'confirm',
        session,
        answer: yes => {
          mode = { kind: 'app', session }
          resolve(yes)
        },
      }
      void draw(messagePage(`${question}\n\nTap: yes    Swipe: cancel`))
    }),
}

async function openRequest(request: string) {
  mode = { kind: 'busy' }
  void redraw()
  setStatus(`Asking ${SERVER} for "${request}"...`)
  try {
    const r = await generate(request)
    if (r.kind === 'spec') {
      setStatus(`Running "${r.spec.name}"`)
      setDetail(r.spec)
      mode = { kind: 'app', session: newSession(r.spec) }
    } else {
      // The glasses UI for questions and refusals is issue #13; show them as text for now.
      const text = r.kind === 'question' ? `${r.question} (${r.options.join(' / ')})` : `Cannot build that: ${r.reason}`
      setStatus(text, true)
      setDetail(r.kind === 'cannot' ? (r.closest ?? text) : text)
      mode = { kind: 'home' }
    }
  } catch (e) {
    const details = (e as { details?: unknown }).details
    setStatus(`Could not make the app: ${(e as Error).message}`, true)
    setDetail(details ?? String(e))
    mode = { kind: 'home' }
  }
  void redraw()
}

/** Counts running action sequences, so the countdown never ticks in the middle of one. */
let busy = 0

async function runInApp(session: Session, actions: Parameters<typeof runActions>[1], extra?: Record<string, StateValue>) {
  busy++
  try {
    await runActions(session, actions, io, extra)
  } catch (e) {
    setStatus(`Action failed: ${(e as Error).message}`, true)
  } finally {
    busy--
  }
  void redraw()
}

// ---- countdown ----------------------------------------------------------------

// One timer for the whole app. It measures real elapsed time instead of trusting
// the interval, because the WebView can delay timers.
let tracked: Page | null = null
let lastTick = 0
let carryMs = 0

setInterval(() => {
  if (mode.kind !== 'app') {
    tracked = null
    return
  }
  const session = mode.session
  const page = session.spec.pages[session.page]!
  const key = page.countdown?.key
  if (key === undefined || !(Number(session.state[key]) > 0)) {
    tracked = null
    return
  }
  if (busy > 0) return
  const now = performance.now()
  if (tracked !== page) {
    tracked = page
    lastTick = now
    carryMs = 0
    return
  }
  const elapsedMs = now - lastTick + carryMs
  const seconds = Math.floor(elapsedMs / 1000)
  if (seconds < 1) return
  lastTick = now
  carryMs = elapsedMs - seconds * 1000
  busy++
  tickCountdown(session, seconds, io)
    .then(changed => changed && void redraw())
    .catch(e => setStatus(`Countdown failed: ${(e as Error).message}`, true))
    .finally(() => busy--)
}, 250)

// ---- input --------------------------------------------------------------------

// CLICK_EVENT is 0 and protobuf drops zero values, so a tap arrives as an
// envelope with no eventType. Resolve the default inside the envelope check.
const typeOf = (env?: { eventType?: OsEventTypeList }) => (env ? (env.eventType ?? OsEventTypeList.CLICK_EVENT) : null)

// UNVERIFIED on hardware: which scroll event a swipe up produces. Checked only in the simulator.
const GESTURE_OF: Partial<Record<OsEventTypeList, Gesture>> = {
  [OsEventTypeList.CLICK_EVENT]: 'tap',
  [OsEventTypeList.SCROLL_TOP_EVENT]: 'swipe_up',
  [OsEventTypeList.SCROLL_BOTTOM_EVENT]: 'swipe_down',
}

function onEvent(event: EvenHubEvent) {
  if (event.audioEvent) return // voice capture comes later

  const menuId = event.menuItemClickEvent?.itemID
  if (menuId !== undefined) {
    if (mode.kind !== 'app') return
    const page = mode.session.spec.pages[mode.session.page]!
    return void runInApp(mode.session, page.menu?.[menuId - 1]?.do)
  }

  const type = typeOf(event.listEvent) ?? typeOf(event.textEvent) ?? typeOf(event.sysEvent)
  if (type === null) return

  if (type === OsEventTypeList.SYSTEM_EXIT_EVENT || type === OsEventTypeList.ABNORMAL_EXIT_EVENT) return cleanup()

  if (mode.kind === 'listening') return // the recording owns the glasses until it ends

  if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    if (mode.kind === 'confirm') return mode.answer(false)
    if (mode.kind === 'home') return void bridge.shutDownPageContainer(1) // system exit dialog, required by review
    mode = { kind: 'home' }
    return void redraw()
  }

  if (type === OsEventTypeList.LONG_PRESS_EVENT) return setStatus('Voice input is not built yet (long press)')

  const gesture = GESTURE_OF[type]
  if (!gesture) return

  switch (mode.kind) {
    case 'home':
      if (gesture === 'tap') {
        const index = event.listEvent?.currentSelectItemIndex ?? 0
        void openRequest(DEMO_REQUESTS[index] ?? DEMO_REQUESTS[0]!)
      }
      return
    case 'confirm':
      return mode.answer(gesture === 'tap')
    case 'app': {
      const session = mode.session
      const page = session.spec.pages[session.page]!
      const list = event.listEvent
      if (list && gesture === 'tap') {
        const c = page.containers.find(c => c.id === list.containerName && c.type === 'list')
        if (c?.type === 'list' && c.onSelect) {
          if (isPlaceholder(c, session.state)) return // the "(empty)" line is not an item
          const index = list.currentSelectItemIndex ?? 0
          // A bound list shows ticks, so read the item from state, not from what was drawn.
          const stored = c.itemsFrom === undefined ? undefined : session.state[c.itemsFrom]
          const item = Array.isArray(stored) ? tickText(stored[index] ?? '') : (list.currentSelectItemName ?? c.items?.[index] ?? '')
          return void runInApp(session, c.onSelect, { index, item })
        }
      }
      return void runInApp(session, page.on?.[gesture])
    }
  }
}

const unsubscribe = bridge.onEvenHubEvent(onEvent)

let cleanedUp = false
function cleanup() {
  if (cleanedUp) return
  cleanedUp = true
  unsubscribe()
}
window.addEventListener('beforeunload', cleanup)

setStatus(`Ready. Server: ${SERVER}`)
await redraw()
console.log('app ready')
