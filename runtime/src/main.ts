// Glasses host app: it only wires things together. Each screen lives in screens/, the stack that
// decides which one is on the glasses in host/screen.ts, and what the screens may use from outside
// (the bridge, the phone page, the server) is handed over in one Host object.
// Home: tap opens the app lists, a long press records the request (hold to talk), double tap exits.

import { waitForEvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { ask, call, generate, stt, SERVER, telegramPair, telegramStatus } from './api.ts'
import { realClock } from './host/animate.ts'
import { AppsStore } from './host/apps.ts'
import type { Host } from './host/context.ts'
import { createDisplay } from './host/display.ts'
import { applyGraphs, graphsFlag } from './host/look.ts'
import { InputReader } from './host/input.ts'
import { phoneLink } from './host/phone-link.ts'
import { Nav } from './host/screen.ts'
import { createStorage, pageStorage } from './host/storage.ts'
import { attachPhone, clearReply, publish, setDetail, setReply, setStatus, showGlasses } from './phone.ts'
import { homeScreen } from './screens/home.ts'

// ?graphs=static or ?graphs=off in the page URL (the QR code's) turns the graphs down without a build.
applyGraphs(graphsFlag(location.search))

const bridge = await waitForEvenAppBridge()

const kv = createStorage(bridge, pageStorage(), text => setStatus(text, true))

// Loaded once, before the first draw of home.
const apps = await AppsStore.load(kv, setStatus)
const display = createDisplay(bridge, text => setStatus(text, true))
let drawn: Promise<unknown> = Promise.resolve()
// The phone page is told what the glasses show after every draw (the lens mirrors the view).
const nav = new Nav(view => {
  drawn = display.show(view)
  // A phone-page error must never stop the glasses from drawing.
  try {
    showGlasses(view)
  } catch (e) {
    console.warn('phone lens', e)
  }
  link.sync()
})

const host: Host = {
  nav,
  api: { generate, stt, ask, call, telegram: { pair: telegramPair, status: telegramStatus } },
  mic: { start: () => bridge.audioControl(true), stop: () => bridge.audioControl(false) },
  exitDialog: () => void bridge.shutDownPageContainer(1),
  apps,
  status: setStatus,
  detail: setDetail,
  reply: setReply,
  clearReply,
  now: () => performance.now(),
  wall: () => Date.now(),
  clock: realClock,
  away: new Map(),
  random: Math.random,
  server: SERVER,
  fakeHeard: import.meta.env.VITE_FAKE_HEARD as string | undefined,
  acceptSilence: !!import.meta.env.VITE_VOICE_ACCEPT_SILENCE,
  frame: (page, id, text) => display.update(page, id, text),
  home: () => homeScreen(host),
}

const link = phoneLink(host, { publish })
attachPhone(link.handlers)

const reader = new InputReader()
const unsubscribe = bridge.onEvenHubEvent((event: EvenHubEvent) => {
  const input = reader.read(event)
  if (!input) return
  if (input.kind === 'exit') return cleanup()
  nav.top.on(input)
})

let cleanedUp = false
function cleanup() {
  if (cleanedUp) return
  cleanedUp = true
  nav.leaveAll()
  unsubscribe()
}
window.addEventListener('beforeunload', cleanup)

setStatus(`Ready. Server: ${SERVER}`)
nav.reset(host.home())
await drawn
console.log('app ready')
