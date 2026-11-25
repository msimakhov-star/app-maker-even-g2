// One-command redraw measurement: npm run measure:redraw -w runtime
// Starts vite and the Even G2 simulator on the measure page, answers the page's input requests
// (swipe down, then a tap before and a tap after the changes), reads the MEASURE lines from the simulator console
// and prints median, p90 and max per method plus what happened to the list selection.
// The numbers are the simulator's, not Bluetooth's. Needs a GUI, so it is not part of `npm run check`.

import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { ConsoleEntry } from './console.ts'
import { MEASURE_DONE, parseResult, parseStep, selectionVerdict, summarize, type MeasureResult } from '../src/measure-log.ts'

// Not the usual ports, so simulators and servers that are already open are left alone.
const VITE_PORT = 5182
const SIM_PORT = 9902
const API = `http://127.0.0.1:${SIM_PORT}/api`
const SETTLE_MS = 600

const root = fileURLToPath(new URL('..', import.meta.url))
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
const input = (action: string) =>
  fetch(`${API}/input`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) })

async function main(): Promise<MeasureResult[]> {
  if (!(await portFree(`${API}/ping`))) throw new Error(`port ${SIM_PORT} is in use`)
  if (!(await portFree(`http://localhost:${VITE_PORT}/`))) throw new Error(`port ${VITE_PORT} is in use`)

  start('npx', ['vite', '--port', String(VITE_PORT), '--strictPort'])
  await until('vite', 30_000, async () => (await fetch(`http://localhost:${VITE_PORT}/measure.html`)).ok)
  start('npx', ['evenhub-simulator', `http://localhost:${VITE_PORT}/measure.html`, '--automation-port', String(SIM_PORT)])
  await until('the simulator', 60_000, async () => (await fetch(`${API}/ping`)).ok)

  const answered = new Set<number>()
  const results: MeasureResult[] = []
  const end = Date.now() + 120_000
  while (Date.now() < end) {
    const entries = await consoleEntries()
    const failure = entries.find(e => e.message.startsWith('MEASURE failed'))
    if (failure) throw new Error(failure.message)
    for (const e of entries) {
      if (answered.has(e.id)) continue
      const step = parseStep(e.message)
      if (!step) continue
      answered.add(e.id)
      // Give the page a moment to start listening before the input arrives.
      await sleep(SETTLE_MS)
      await input(step.step === 'down' ? 'down' : 'click')
    }
    for (const e of entries) {
      const r = parseResult(e.message)
      if (r && !results.some(x => x.method === r.method)) results.push(r)
    }
    if (entries.some(e => e.message.trim() === MEASURE_DONE)) {
      if (process.env.MEASURE_DEBUG) for (const e of entries) if (e.message.startsWith('MEASURE')) console.log(e.id, e.message.slice(0, 160))
      return results
    }
    await sleep(250)
  }
  throw new Error('timed out waiting for the measurement to finish')
}

const f = (n: number) => n.toFixed(2).padStart(8)

let results: MeasureResult[] = []
let crashed: Error | null = null
try {
  results = await main()
} catch (e) {
  crashed = e as Error
} finally {
  stopAll()
}

if (results.length) {
  console.log(`${'method'.padEnd(8)} ${'n'.padStart(3)} ${'median ms'.padStart(9)} ${'p90 ms'.padStart(8)} ${'max ms'.padStart(8)}  list selection`)
  for (const r of results) {
    const s = summarize(r.ms)
    console.log(`${r.method.padEnd(8)} ${String(s.n).padStart(3)} ${f(s.median).padStart(9)} ${f(s.p90)} ${f(s.max)}  ${selectionVerdict(r)}`)
  }
  console.log('Simulator numbers, not Bluetooth. Keep the simulator window visible while it runs.')
}
if (crashed) console.error(`measure-redraw could not finish: ${crashed.message}`)
process.exit(crashed || results.length < 2 ? 1 : 0)
