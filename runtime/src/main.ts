// Glasses host app. Home shows a list of things to make; picking one asks the
// server for a spec, then the engine runs it. Double-tap goes back (or exits
// from home). On home a long press records the request (hold to talk); inside an
// app a long press belongs to the system's contextual menu, so the host ignores it.

import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import { tickText, type Gesture, type Page, type StateValue } from '@appmaker/shared'
import { ask, call, generate, stt, SERVER, type GenerateOutcome } from './api.ts'
import { newSession, runActions, tickCountdown, type Io, type Session } from './engine.ts'
import { isPlaceholder, renderPage, textOnlyChanges, type RenderedPage } from './render.ts'
import { setDetail, setStatus } from './phone.ts'
import { MIN_SECONDS, Recording, type StopReason } from './voice.ts'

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

// Home is a text page on purpose. Seen in the simulator: a long press on a LIST first
// fires a click on the selected row, so a list here would open an app instead of listening.
const homePage: Page = {
  containers: [
    { id: 'title', type: 'text', text: 'APP MAKER', x: 0, y: 0, w: 576, h: 60 },
    { id: 'how', type: 'text', text: 'Hold: say the app you want\n\nTap: example apps', input: true, x: 0, y: 60, w: 576, h: 228 },
  ],
}
const appsPage: Page = {
  containers: [
    { id: 'title', type: 'text', text: 'EXAMPLE APPS', x: 0, y: 0, w: 576, h: 48 },
    { id: 'requests', type: 'list', items: DEMO_REQUESTS, input: true, x: 0, y: 48, w: 576, h: 240 },
  ],
}
const messagePage = (text: string): Page => ({ containers: [{ id: 'msg', type: 'text', text, input: true }] })

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)

/** A question from the server: the question on top, the options as the input list below. */
const questionPage = (question: string, options: string[]): Page => ({
  containers: [
    { id: 'question', type: 'text', text: clip(question, 120), x: 0, y: 0, w: 576, h: 96 },
    { id: 'options', type: 'list', items: options.map(o => clip(o, 64)), input: true, x: 0, y: 96, w: 576, h: 192 },
  ],
})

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

type EndReason = 'release' | 'tap' | 'cancel' | StopReason

type Mode =
  | { kind: 'home' }
  | { kind: 'apps' }
  | { kind: 'busy'; text: string }
  | { kind: 'notice'; text: string; onTap?: () => void }
  | { kind: 'question'; request: string; options: string[]; page: Page }
  | { kind: 'app'; session: Session }
  | { kind: 'recording'; holdToTalk: boolean; feed: (pcm: Uint8Array) => void; end: (why: EndReason) => void }
  | { kind: 'confirm'; session: Session; answer: (yes: boolean) => void }

let mode: Mode = { kind: 'home' }

const noticeMode = (text: string, onTap?: () => void): Mode => ({ kind: 'notice', text, onTap })
function showNotice(text: string, onTap?: () => void) {
  mode = noticeMode(text, onTap)
  void redraw()
}

function redraw() {
  switch (mode.kind) {
    case 'home':
      return draw(homePage)
    case 'apps':
      return draw(appsPage)
    case 'busy':
    case 'notice':
      return draw(messagePage(mode.text))
    case 'question':
      return draw(mode.page)
    case 'app':
      return draw(mode.session.spec.pages[mode.session.page]!, mode.session.state)
    case 'confirm':
    case 'recording':
      return // drawn by io.confirm / hear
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
    try {
      // Speech to text ends a short phrase with a full stop ("Oat milk."), which looks wrong
      // as a list item or a note, so sentence punctuation at the end is dropped.
      return (await hear(`${hint}\n\nTap when done`, { holdToTalk: false })).replace(/[.!?]+$/, '')
    } catch (e) {
      // Inside an app the failure shows on the phone only; the engine skips the rest of the actions.
      setStatus(`Listening failed: ${(e as Error).message}`, true)
      return ''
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

// ---- voice ----------------------------------------------------------------------

/** Why the last hear() returned nothing, so the caller can tell the user. */
type Miss = 'silent' | 'short' | 'cancelled'
let lastMiss: Miss | null = null
const MISS_TEXT: Record<Miss, string> = {
  silent: "Didn't hear anything. Hold, speak, then release.",
  short: 'Too short. Hold while you speak.',
  cancelled: 'Cancelled.',
}

/** Records one utterance and returns the words ('' when nothing usable was heard).
 * Throws when speech to text fails; the microphone is always switched off again. */
async function hear(prompt: string, opts: { holdToTalk: boolean }): Promise<string> {
  lastMiss = null
  const fake = import.meta.env.VITE_FAKE_HEARD as string | undefined
  if (fake) return fake

  const rec = new Recording()
  let end!: (why: EndReason) => void
  const ended = new Promise<EndReason>(resolve => (end = resolve))
  const checkStop = () => {
    const reason = rec.shouldStop(!opts.holdToTalk)
    if (reason) end(reason)
  }
  // The microphone takes a moment to open (about a second in the simulator). Words spoken
  // before that are lost, so the cue to speak is drawn only when the first audio arrives.
  let live = false
  const feed = (pcm: Uint8Array) => {
    if (!live) {
      live = true
      void draw(messagePage(prompt))
    }
    rec.add(pcm)
    checkStop()
  }
  mode = { kind: 'recording', holdToTalk: opts.holdToTalk, feed, end }
  void draw(messagePage('One moment...'))
  // Chunks may stop coming (a dead mic), so the clock also checks the limits.
  const timer = setInterval(checkStop, 250)
  let why: EndReason
  try {
    await bridge.audioControl(true)
    why = await ended
  } finally {
    clearInterval(timer)
    await bridge.audioControl(false)
  }

  const bytes = rec.bytes()
  const miss: Miss | null =
    why === 'cancel'
      ? 'cancelled'
      : bytes.length === 0
        ? 'silent'
        : rec.seconds() < MIN_SECONDS
          ? 'short'
          : !rec.heardSpeech && !import.meta.env.VITE_VOICE_ACCEPT_SILENCE
            ? 'silent'
            : null
  // The loudness figure is there so the speech threshold can be tuned with a real voice.
  setStatus(
    `Recorded ${rec.seconds().toFixed(1)}s, ${bytes.length} bytes, peak ${rec.peak} (ended: ${why})${miss ? `. ${MISS_TEXT[miss]}` : ''}`,
  )
  if (miss) {
    lastMiss = miss
    return ''
  }
  mode = { kind: 'busy', text: 'Working out what you said...' }
  void redraw()
  const text = await stt(bytes)
  if (!text) lastMiss = 'silent'
  return text
}

const sttNotice = (e: unknown) =>
  [404, 503].includes((e as { status?: number }).status ?? 0)
    ? 'Speech to text is not set up on the server yet.'
    : `Speech to text: ${clip((e as Error).message, 120)}`

async function createByVoice() {
  if (mode.kind !== 'home') return
  let text: string
  try {
    text = await hear('Listening...\n\nSay the app you want.\nRelease when done.', { holdToTalk: true })
  } catch (e) {
    setStatus(sttNotice(e), true)
    return showNotice(`${sttNotice(e)}\n\nTap: back`)
  }
  if (text) return void openRequest(text)
  showNotice(`${MISS_TEXT[lastMiss ?? 'silent']}\n\nTap: back`)
}

// ---- creating an app ------------------------------------------------------------

/** Turns one server reply into the next host mode. The first request and an answered
 * question both end here. */
function handleOutcome(request: string, r: GenerateOutcome, answered: boolean): Mode {
  switch (r.kind) {
    case 'spec':
      setStatus(`Running "${r.spec.name}"`)
      setDetail(r.spec)
      return { kind: 'app', session: newSession(r.spec) }
    case 'cannot': {
      const reason = clip(r.reason, 160)
      setStatus(`Cannot build that: ${r.reason}`, true)
      setDetail(r.closest ?? r.reason)
      const closest = r.closest
      if (!closest) return noticeMode(`Can't build that:\n${reason}\n\nTap: back`)
      return noticeMode(`Can't build that:\n${reason}\n\nTap: use "${clip(closest.name, 30)}" instead\nDouble tap: back`, () => {
        setStatus(`Running "${closest.name}"`)
        mode = { kind: 'app', session: newSession(closest) }
        void redraw()
      })
    }
    case 'question':
      // The server allows one question per request. A second one is a server fault, not a loop.
      if (answered || r.options.length === 0) {
        setStatus(`Unexpected question: ${r.question}`, true)
        return noticeMode('Could not make the app.\nThe server asked again.\n\nTap: back')
      }
      setStatus(`Question: ${r.question}`)
      setDetail({ question: r.question, options: r.options })
      return { kind: 'question', request, options: r.options, page: questionPage(r.question, r.options) }
  }
}

async function openRequest(request: string, answer?: string) {
  mode = { kind: 'busy', text: `Making your app...\n\n"${clip(request, 120)}"` }
  void redraw()
  setStatus(`Asking ${SERVER} for "${request}"${answer === undefined ? '' : ` (answer: ${answer})`}...`)
  try {
    mode = handleOutcome(request, await generate(request, undefined, answer), answer !== undefined)
  } catch (e) {
    const details = (e as { details?: unknown }).details
    setStatus(`Could not make the app: ${(e as Error).message}`, true)
    setDetail(details ?? String(e))
    const serverMessage = (details as { error?: unknown } | undefined)?.error
    mode = noticeMode(
      `Could not make the app.\n${clip(typeof serverMessage === 'string' ? serverMessage : (e as Error).message, 100)}\n\nTap: back`,
    )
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

let longPressEndedAt = -Infinity

function onEvent(event: EvenHubEvent) {
  if (event.audioEvent) {
    if (mode.kind === 'recording') {
      const pcm: unknown = event.audioEvent.audioPcm
      // Depending on the host the bytes can arrive as a plain array, so normalise them.
      mode.feed(pcm instanceof Uint8Array ? pcm : new Uint8Array(pcm as ArrayLike<number>))
    }
    return
  }

  const menuId = event.menuItemClickEvent?.itemID
  if (menuId !== undefined) {
    if (mode.kind !== 'app') return
    const page = mode.session.spec.pages[mode.session.page]!
    return void runInApp(mode.session, page.menu?.[menuId - 1]?.do)
  }

  const type = typeOf(event.listEvent) ?? typeOf(event.textEvent) ?? typeOf(event.sysEvent)
  if (type === null) return

  // Seen in the simulator: releasing a long press on a list also fires a click on the selected
  // row, 10 ms later. Without this guard, opening the menu on a checklist would tick an item.
  if (type === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) longPressEndedAt = performance.now()
  if (event.listEvent && type === OsEventTypeList.CLICK_EVENT && performance.now() - longPressEndedAt < 400) return

  if (type === OsEventTypeList.SYSTEM_EXIT_EVENT || type === OsEventTypeList.ABNORMAL_EXIT_EVENT) return cleanup()

  if (mode.kind === 'recording') {
    // The recording owns the glasses until it ends: every other gesture is ignored.
    if (type === OsEventTypeList.LONG_PRESS_RELEASE_EVENT && mode.holdToTalk) mode.end('release')
    else if (type === OsEventTypeList.CLICK_EVENT) mode.end('tap')
    else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) mode.end('cancel')
    return
  }

  if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    if (mode.kind === 'confirm') return mode.answer(false)
    if (mode.kind === 'home') return void bridge.shutDownPageContainer(1) // system exit dialog, required by review
    mode = { kind: 'home' }
    return void redraw()
  }

  // On home there is no contextual menu, so the long press is ours. Anywhere else it is the
  // system's (or meaningless), and the host must not touch it.
  if (type === OsEventTypeList.LONG_PRESS_EVENT) return mode.kind === 'home' ? void createByVoice() : undefined

  const gesture = GESTURE_OF[type]
  if (!gesture) return

  switch (mode.kind) {
    case 'home':
      if (gesture === 'tap') {
        mode = { kind: 'apps' }
        void redraw()
      }
      return
    case 'apps':
      if (gesture === 'tap') {
        const index = event.listEvent?.currentSelectItemIndex ?? 0
        void openRequest(DEMO_REQUESTS[index] ?? DEMO_REQUESTS[0]!)
      }
      return
    case 'confirm':
      return mode.answer(gesture === 'tap')
    case 'notice':
      if (gesture !== 'tap') return
      if (mode.onTap) return mode.onTap()
      mode = { kind: 'home' }
      return void redraw()
    case 'question':
      if (gesture === 'tap') {
        const { request, options } = mode
        const answer = options[event.listEvent?.currentSelectItemIndex ?? 0] ?? options[0]!
        void openRequest(request, answer)
      }
      return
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
