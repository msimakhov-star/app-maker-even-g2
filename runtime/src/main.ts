// Glasses host app. Home shows a list of things to make; picking one asks the
// server for a spec, then the engine runs it. Double-tap goes back (or exits
// from home). Long press is reserved for voice (issue "Voice capture").

import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  RebuildPageContainer,
  waitForEvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import type { Gesture, Page, StateValue } from '@appmaker/shared'
import { ask, call, generate, SERVER } from './api.ts'
import { newSession, runActions, type Io, type Session } from './engine.ts'
import { renderPage, type RenderedPage } from './render.ts'
import { setDetail, setStatus } from './phone.ts'

const bridge = await waitForEvenAppBridge()

// ---- host pages (not generated) -------------------------------------------

const DEMO_REQUESTS = ['Push-up counter', 'Physics quiz', 'Tell my group I am late']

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

/** Serialises writes to the glasses: the BLE queue cannot take overlapping rebuilds. */
function draw(page: Page, state: Record<string, StateValue> = {}) {
  const r: RenderedPage = renderPage(page, state)
  const payload = {
    containerTotalNum: r.containerTotalNum,
    textObject: r.textObject.length ? r.textObject : undefined,
    listObject: r.listObject.length ? r.listObject : undefined,
    menuObject: r.menuObject,
  }
  drawing = drawing.then(async () => {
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
      return // drawn by io.confirm
  }
}

const io: Io = {
  ask,
  call,
  changed: () => void redraw(),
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

async function runInApp(session: Session, actions: Parameters<typeof runActions>[1], extra?: Record<string, StateValue>) {
  try {
    await runActions(session, actions, io, extra)
  } catch (e) {
    setStatus(`Action failed: ${(e as Error).message}`, true)
  }
  void redraw()
}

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
          const index = list.currentSelectItemIndex ?? 0
          return void runInApp(session, c.onSelect, { index, item: list.currentSelectItemName ?? c.items[index] ?? '' })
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
