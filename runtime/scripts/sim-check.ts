// One-command simulator check: npm run sim:check -w runtime
// Starts vite and the Even G2 simulator on the harness page, then for every spec takes a
// screenshot, sends tap / swipe down / swipe up, takes another, reads the simulator console,
// and double-taps to move on. Fails on a blank screen, a console error, or a stuck harness.
// Needs a GUI (the simulator opens a window), so it is not part of `npm run check`.

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { errorsAfter, lastId, latestState, type ConsoleEntry } from './console.ts'
import { countLitPixels } from './png.ts'

// Not the usual 5173 / 9898, so a simulator Mike already has open is left alone.
const VITE_PORT = 5180
const SIM_PORT = 9899
const API = `http://127.0.0.1:${SIM_PORT}/api`
const MIN_LIT = 20
const SETTLE_MS = 400

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'sim-check-out')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

const children: ChildProcess[] = []
function start(cmd: string, args: string[]) {
  // Own process group, so npx and the real binary behind it are both stopped.
  const child = spawn(cmd, args, { cwd: root, stdio: 'ignore', detached: true })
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
    await sleep(200)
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

const consoleEntries = async (): Promise<ConsoleEntry[]> => ((await (await fetch(`${API}/console`)).json()) as { entries: ConsoleEntry[] }).entries
const screenshot = async () => Buffer.from(await (await fetch(`${API}/screenshot/glasses`)).arrayBuffer())
const input = (action: string) =>
  fetch(`${API}/input`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) })

interface Row {
  spec: string
  before: number
  after: number
  errors: string[]
  problems: string[]
}

async function main(): Promise<Row[]> {
  if (!(await portFree(`http://127.0.0.1:${SIM_PORT}/api/ping`))) throw new Error(`port ${SIM_PORT} is in use`)
  if (!(await portFree(`http://localhost:${VITE_PORT}/`))) throw new Error(`port ${VITE_PORT} is in use`)
  mkdirSync(outDir, { recursive: true })

  start('npx', ['vite', '--port', String(VITE_PORT), '--strictPort'])
  await until('vite', 30_000, async () => (await fetch(`http://localhost:${VITE_PORT}/harness.html`)).ok)
  start('npx', ['evenhub-simulator', `http://localhost:${VITE_PORT}/harness.html`, '--automation-port', String(SIM_PORT)])
  await until('the simulator', 60_000, async () => (await fetch(`${API}/ping`)).ok)

  let state = await until('the first HARNESS line', 30_000, async () => latestState(await consoleEntries()))
  if (state === 'done') throw new Error('harness finished before it started')
  const total = state.total
  const rows: Row[] = []

  for (let i = 1; i <= total; i++) {
    const row: Row = { spec: '?', before: 0, after: 0, errors: [], problems: [] }
    rows.push(row)
    const entries = await consoleEntries()
    state = latestState(entries) ?? 'done'
    if (state === 'done' || state.index !== i) {
      row.problems.push(`harness is at ${state === 'done' ? 'done' : state.index}, expected ${i}`)
      break
    }
    row.spec = state.spec
    // Errors logged before this point belong to earlier rows (or to start-up) and are not repeated here.
    const seen = lastId(entries)

    const shotBefore = await screenshot()
    writeFileSync(join(outDir, `${String(i).padStart(2, '0')}-${row.spec}-before.png`), shotBefore)
    row.before = countLitPixels(shotBefore)
    if (row.before < MIN_LIT) row.problems.push('blank before input')

    // Spaced inputs: two clicks close together can read as a double click.
    for (const action of ['click', 'down', 'up']) {
      const res = await input(action)
      if (!res.ok) row.problems.push(`input ${action} returned ${res.status}`)
      await sleep(SETTLE_MS)
    }

    const shotAfter = await screenshot()
    writeFileSync(join(outDir, `${String(i).padStart(2, '0')}-${row.spec}-after.png`), shotAfter)
    row.after = countLitPixels(shotAfter)
    if (row.after < MIN_LIT) row.problems.push('blank after input')

    // Errors the page logged while this spec was on screen. The error list is checked again
    // after the advance below, so an async failure from the last action is still caught.
    await input('double_click')
    await sleep(SETTLE_MS)
    const wanted = i === total ? 'done' : i + 1
    try {
      await until(`harness to reach ${wanted}`, 5000, async () => {
        const s = latestState(await consoleEntries())
        return s === 'done' ? wanted === 'done' : s !== null && s.index === wanted
      })
    } catch {
      row.problems.push(`double tap did not advance to ${wanted}`)
    }
    const after = await consoleEntries()
    row.errors = errorsAfter(after, seen).map(e => e.message)
    if (row.errors.length) row.problems.push('console errors')
    if (row.problems.some(p => p.startsWith('double tap'))) break
  }
  return rows
}

function table(rows: Row[]): string {
  const w = Math.max(4, ...rows.map(r => r.spec.length))
  const line = (a: string, b: string, c: string, d: string, e: string) => `${a.padEnd(w)}  ${b.padStart(6)}  ${c.padStart(6)}  ${d.padStart(6)}  ${e}`
  return [
    line('spec', 'before', 'after', 'errors', 'result'),
    ...rows.map(r => line(r.spec, String(r.before), String(r.after), String(r.errors.length), r.problems.length ? `FAIL (${r.problems.join('; ')})` : 'PASS')),
  ].join('\n')
}

let rows: Row[] = []
let crashed: Error | null = null
try {
  rows = await main()
} catch (e) {
  crashed = e as Error
} finally {
  stopAll()
}

if (rows.length) console.log(table(rows))
for (const r of rows) for (const msg of r.errors) console.log(`  ${r.spec}: ${msg}`)
if (crashed) console.error(`sim-check could not finish: ${crashed.message}`)
const failed = crashed !== null || rows.length === 0 || rows.some(r => r.problems.length > 0)
console.log(failed ? 'sim-check FAILED' : `sim-check passed: ${rows.length} specs, screenshots in ${outDir}`)
process.exit(failed ? 1 : 0)
