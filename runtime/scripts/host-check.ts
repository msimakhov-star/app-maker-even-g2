// Host flow check: npm run host:check -w runtime
// Drives the REAL glasses app (index.html and main.ts, not the spec harness) in the simulator
// through its main flows, and fails on the first thing that does not happen. It is the
// characterisation test for any restructure of main.ts: run it before and after.
// Needs a GUI (the simulator opens a window), so it is not part of `npm run check`.
//
// The server is started with no LLM provider so /generate answers from the keyword stub at once.
// Voice is faked with VITE_FAKE_HEARD, so no microphone is needed.

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lastId, type ConsoleEntry } from './console.ts'
import { countLitPixels } from './png.ts'
import { EXAMPLES } from '@appmaker/shared'

// Not the usual ports, so simulators and servers Mike already has open are left alone.
const VITE_PORT = 5181
const SIM_PORT = 9897
const SERVER_PORT = 8797
const API = `http://127.0.0.1:${SIM_PORT}/api`
const MIN_LIT = 20
const SETTLE_MS = 500
const STATUS_TIMEOUT_MS = 8000
// The stub answers at once. If "Running" takes longer than this after "Asking", a real provider
// is answering and the check would be slow and flaky.
const STUB_MAX_MS = 3000

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const serverDir = join(root, '..', 'server')
const outDir = join(root, 'host-check-out')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

const children: ChildProcess[] = []
function start(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  // Own process group, so npx and the real binary behind it are both stopped.
  const child = spawn(cmd, args, { cwd, stdio: 'ignore', detached: true, env: { ...process.env, ...env } })
  children.push(child)
  return child
}
function stopAll() {
  for (const c of children) {
    if (c.pid && c.exitCode === null) {
      try {
        process.kill(-c.pid, 'SIGTERM')
      } catch {
        // already gone
      }
    }
  }
}
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    stopAll()
    process.exit(130)
  })

async function until<T>(what: string, timeoutMs: number, probe: () => Promise<T | null | undefined | false>): Promise<T> {
  const end = Date.now() + timeoutMs
  for (;;) {
    try {
      const v = await probe()
      if (v) return v
    } catch {
      // not ready yet
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await sleep(100)
  }
}

async function portFree(url: string) {
  try {
    await fetch(url)
    return false
  } catch {
    return true
  }
}

const entries = async (): Promise<ConsoleEntry[]> => ((await (await fetch(`${API}/console`)).json()) as { entries: ConsoleEntry[] }).entries
const screenshot = async () => Buffer.from(await (await fetch(`${API}/screenshot/glasses`)).arrayBuffer())
async function send(action: string) {
  const res = await fetch(`${API}/input`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) })
  if (!res.ok) throw new Error(`input ${action} returned ${res.status}`)
  await sleep(SETTLE_MS)
}

let shots = 0
async function lit(label: string) {
  const png = await screenshot()
  const n = countLitPixels(png)
  writeFileSync(join(outDir, `${String(++shots).padStart(2, '0')}-${label.replace(/\W+/g, '-')}.png`), png)
  if (n < MIN_LIT) throw new Error(`${label}: the glasses screen is blank (${n} lit pixels)`)
}

/** How many menu items an example app has on its start page (the app made by fake voice is one). */
function ownMenuItems(example: string): number {
  const spec = EXAMPLES[example] as { start: string; pages: Record<string, { menu?: unknown[] }> }
  return spec.pages[spec.start]?.menu?.length ?? 0
}

const statusText = (e: ConsoleEntry) => {
  const i = e.message.indexOf('[status] ')
  return i < 0 ? null : e.message.slice(i + 9)
}

/** A [status] line (setStatus logs them) starting with `prefix`, logged after entry `after`. */
async function status(prefix: string, after: number, timeoutMs = STATUS_TIMEOUT_MS) {
  return until(`status "${prefix}"`, timeoutMs, async () => (await entries()).find(e => e.id > after && statusText(e)?.startsWith(prefix)) ?? null)
}

/** One 401 from our own server is expected at most once per run: after the server lock (#29) the
 * simulator keeps its device identity between runs, and when the server's device file is new the
 * first call answers 401 and the app registers again by itself. The step that logged it must still
 * reach its expected screen, which `step` checks before this runs. A second 401 is a real failure. */
let allowed401 = 1
let allowedFull = 1
const isReRegistration = (e: ConsoleEntry) => /\b401\b/.test(e.message) && e.message.includes(`localhost:${SERVER_PORT}/`)

/** No console error since `after`. Every error-level entry fails the run: nothing here may log one,
 * apart from the single expected 401 above. */
async function noErrors(label: string, after: number) {
  const bad = (await entries()).filter(e => {
    if (e.id <= after || e.level !== 'error') return false
    if (allowed401 > 0 && isReRegistration(e)) {
      allowed401--
      console.log(`    (one 401 then a fresh registration, as designed: ${e.message.slice(0, 80)})`)
      return false
    }
    // Earlier runs may have filled the saved list (before this check deleted its own app). The app
    // then drops the oldest one, by design, and says so in red. Allowed once: the run deletes the
    // app it made at the end, so the list never grows again.
    if (allowedFull > 0 && e.message.includes('Saved apps are full')) {
      allowedFull--
      console.log('    (the saved list was full from earlier runs: the oldest app was dropped, as designed)')
      return false
    }
    return true
  })
  if (bad.length) throw new Error(`${label}: console error: ${bad.map(e => e.message).join(' | ')}`)
}

let cursor = -1
const mark = async () => (cursor = lastId(await entries()))

async function step(label: string, action: string, expect?: () => Promise<void>) {
  const after = await mark()
  await send(action)
  if (expect) await expect()
  await noErrors(label, after)
  console.log(`ok  ${label}`)
}

/** "Asking" then "Running" with the stub: both must show, and quickly. */
async function asksThenRuns() {
  const a = await status('Asking ', cursor)
  const t0 = Date.now()
  const r = await status('Running "', a.id)
  if (Date.now() - t0 > STUB_MAX_MS) throw new Error(`the server took over ${STUB_MAX_MS} ms to answer: it is not the keyword stub`)
  return r
}

async function main() {
  const probes: [string, number, string][] = [
    ['simulator', SIM_PORT, 'api/ping'],
    ['vite', VITE_PORT, ''],
    ['server', SERVER_PORT, ''],
  ]
  for (const [name, port, path] of probes) if (!(await portFree(`http://127.0.0.1:${port}/${path}`))) throw new Error(`port ${port} (${name}) is in use`)
  mkdirSync(outDir, { recursive: true })

  // server/.env may name a provider. loadEnvFile never overrides a variable that is already set,
  // so empty values here win and the stub answers.
  // ALLOWED_ORIGINS: after the server lock (#29) CORS answers only listed origins, and this page is
  // served from VITE_PORT. Before #29 the variable is simply unused.
  start('npx', ['tsx', 'src/index.ts'], serverDir, {
    PORT: String(SERVER_PORT),
    LLM_PROVIDER: '',
    ANTHROPIC_API_KEY: '',
    STT_FAKE_TEXT: '',
    // No Telegram: since #84 a server with a token and a paired chat polls the bot all the time, and two
    // servers polling one bot take each other's messages (Telegram answers 409).
    TELEGRAM_BOT_TOKEN: '',
    ALLOWED_ORIGINS: `http://localhost:${VITE_PORT},http://127.0.0.1:${VITE_PORT}`,
  })
  await until('the server', 30_000, async () => (await fetch(`http://localhost:${SERVER_PORT}/`)).status > 0)

  start('npx', ['vite', '--port', String(VITE_PORT), '--strictPort'], root, {
    VITE_SERVER_URL: `http://localhost:${SERVER_PORT}`,
    VITE_FAKE_HEARD: 'Count my push-ups',
  })
  await until('vite', 30_000, async () => (await fetch(`http://localhost:${VITE_PORT}/index.html`)).ok)
  start('npx', ['evenhub-simulator', `http://localhost:${VITE_PORT}/index.html`, '--automation-port', String(SIM_PORT)], root)
  await until('the simulator', 60_000, async () => (await fetch(`${API}/ping`)).ok)
  await until('"app ready"', 60_000, async () => (await entries()).some(e => e.message.trim() === 'app ready'))
  await mark()
  await sleep(SETTLE_MS)
  await lit('home')
  await noErrors('start-up', -1)
  console.log('ok  home is lit, no console errors')

  // The simulator may keep saved apps between runs (its page storage), so "nothing is saved"
  // cannot be assumed. The first tap on home opens either EXAMPLE APPS (nothing saved) or MY APPS.
  // The next tap tells them apart: on examples it asks the server, on MY APPS it opens row 0 at once.
  await step('home tap shows a list', 'click', () => lit('first list'))
  let from = 'My apps list'
  await step('list tap opens an app', 'click', async () => {
    const hit = await until('Asking or Running', STATUS_TIMEOUT_MS, async () =>
      (await entries()).find(e => e.id > cursor && (statusText(e)?.startsWith('Asking ') || statusText(e)?.startsWith('Running "'))) ?? null,
    )
    if (statusText(hit)?.startsWith('Asking ')) {
      from = 'example list'
      const t0 = Date.now()
      await status('Running "', hit.id, STUB_MAX_MS + STATUS_TIMEOUT_MS)
      if (Date.now() - t0 > STUB_MAX_MS) throw new Error(`the server took over ${STUB_MAX_MS} ms to answer: it is not the keyword stub`)
    }
    await sleep(SETTLE_MS)
    await lit('first app')
  })
  console.log(`    (first app came from the ${from})`)

  await step('tap inside the app', 'click', () => lit('app after tap'))
  await step('double tap goes home', 'double_click', () => lit('home again'))
  await step('home tap shows a list again', 'click', () => lit('list again'))
  await step('double tap on the list goes home', 'double_click', () => lit('home third time'))

  // Fake voice: the long press creates an app at once. The release afterwards must change nothing.
  await step('long press creates an app by voice', 'long_press', async () => {
    await asksThenRuns()
    await send('long_press_release')
    await lit('app made by voice')
  })

  await step('double tap goes home after voice', 'double_click', () => lit('home after voice'))
  await step('home tap opens My apps', 'click', () => lit('my apps'))
  await step('My apps row opens a saved app', 'click', async () => {
    await status('Running "', cursor)
    await sleep(SETTLE_MS)
    await lit('saved app')
  })
  // Every run makes one app by voice, and the saved list is capped, so the run deletes it again
  // through the app's own menu (#54). This also checks "Delete app". In the simulator the menu opens
  // with context_menu, each down moves one item, and a click picks it. The menu is the app's own
  // items, then "Change by voice", then "Delete app".
  const downs = ownMenuItems('push-ups') + 1
  await step('the menu picks "Delete app"', 'context_menu', async () => {
    for (let i = 0; i < downs; i++) await send('down')
    await send('click')
    await lit('delete asks first')
  })
  await step('tap deletes the app it made and goes home', 'click', async () => {
    await status('Deleted "', cursor)
    await lit('home after delete')
  })
}

let crashed: Error | null = null
try {
  await main()
} catch (e) {
  crashed = e as Error
} finally {
  stopAll()
}
if (crashed) {
  console.error(`host-check FAILED: ${crashed.message}`)
  process.exit(1)
}
console.log(`host-check passed, screenshots in ${outDir}`)
process.exit(0)
