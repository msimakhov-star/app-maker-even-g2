// Orb test app: npm run measure:orb -w runtime. Separate from the main glasses UI on purpose.
// Starts vite and the simulator on orb.html, reads the byte layout of image data back from
// screenshots, and prints how long each orb frame takes. Simulator numbers, not Bluetooth:
// the simulator README says it processes images faster than the glasses. Needs a GUI.

import { spawn, type ChildProcess } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ConsoleEntry } from './console.ts'
import { decodePng } from './png.ts'

const VITE_PORT = 5183
const SIM_PORT = 9903
const API = `http://127.0.0.1:${SIM_PORT}/api`
const root = fileURLToPath(new URL('..', import.meta.url))
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const children: ChildProcess[] = []
const start = (cmd: string, args: string[]) => children.push(spawn(cmd, args, { cwd: root, stdio: 'ignore', detached: true }))
const stopAll = () => {
  for (const c of children) if (c.pid && c.exitCode === null) try { process.kill(-c.pid, 'SIGTERM') } catch { /* gone */ }
}
process.on('SIGINT', () => (stopAll(), process.exit(130)))

async function until<T>(what: string, ms: number, probe: () => Promise<T | null | undefined | false>): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    try { const v = await probe(); if (v) return v } catch { /* not ready */ }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await sleep(200)
  }
}
const entries = async () => ((await (await fetch(`${API}/console`)).json()) as { entries: ConsoleEntry[] }).entries
const lum = (png: Buffer, x: number, y: number) => {
  const img = decodePng(png)
  const i = (y * img.width + x) * 4
  return img.data[i + 3] === 0 ? 0 : img.data[i + 1]! - img.data[i]! // lit = green; background is transparent
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!
try {
  start('npx', ['vite', '--port', String(VITE_PORT), '--strictPort'])
  await until('vite', 30_000, async () => (await fetch(`http://localhost:${VITE_PORT}/orb.html`)).ok)
  start('npx', ['evenhub-simulator', `http://localhost:${VITE_PORT}/orb.html`, '--automation-port', String(SIM_PORT)])
  await until('the simulator', 60_000, async () => (await fetch(`${API}/ping`)).ok)
  const seen = new Set<number>()
  const end = Date.now() + 120_000
  let done = false
  while (!done && Date.now() < end) {
    for (const e of await entries()) {
      if (seen.has(e.id) || !e.message.startsWith('ORB')) continue
      seen.add(e.id)
      console.log(e.message.length > 200 ? `${e.message.slice(0, 200)}...` : e.message)
      const m = e.message.match(/^ORB pattern (\w+) (\S+) (\d+) (\d+) (\d+)/)
      if (m) {
        await sleep(800)
        const png = Buffer.from(await (await fetch(`${API}/screenshot/glasses`)).arrayBuffer())
        writeFileSync(`${root}host-check-out/orb-${m[1]}.png`, png)
        const [x, y] = [Number(m[4]), Number(m[5])]
        console.log(`  ${m[1]}: pixel(0,0)=${lum(png, x, y)} pixel(1,0)=${lum(png, x + 1, y)} block(10,4)=${lum(png, x + 10, y + 4)} off(4,4)=${lum(png, x + 4, y + 4)}`)
      }
      const f = e.message.match(/^ORB result (.*)$/)
      if (f) {
        const r = JSON.parse(f[1]!) as { size: number; bytes: number; alone: number[]; withOrb: number[]; frameMs: number[]; frames: number; raster: number[] }
        const p90 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.9)]!
        console.log(`  orb frame: ${r.size}x${r.size}, 16 grey levels, ${r.bytes} bytes before LZ4; send median ${median(r.frameMs).toFixed(1)} ms; drawing it ${median(r.raster).toFixed(2)} ms`)
        console.log(`  text update, no orb:   median ${median(r.alone).toFixed(1)} ms, p90 ${p90(r.alone).toFixed(1)} ms`)
        console.log(`  text update, with orb: median ${median(r.withOrb).toFixed(1)} ms, p90 ${p90(r.withOrb).toFixed(1)} ms (${r.frames} orb frames meanwhile)`)
      }
      if (e.message === 'ORB done') done = true
    }
    if (done) {
      // The busy screen's own loop (setTimeout-paced, unlike the timing loop above) must keep moving.
      const shot = async () => Buffer.from(await (await fetch(`${API}/screenshot/glasses`)).arrayBuffer())
      const a = await shot()
      await sleep(1000)
      const b = await shot()
      writeFileSync(`${root}host-check-out/orb-frame.png`, b)
      let changed = 0
      for (let y = 8; y < 104; y++) for (let x = 472; x < 568; x++) if (lum(a, x, y) !== lum(b, x, y)) changed++
      console.log(`  busy screen orb: ${changed} of ${96 * 96} pixels changed in 1 s (${changed > 50 ? 'animating' : 'NOT animating'})`)
    } else await sleep(250)
  }
  if (!done) throw new Error('timed out')
} finally {
  stopAll()
}
