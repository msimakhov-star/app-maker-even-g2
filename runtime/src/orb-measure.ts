// Orb test app for the simulator (loaded by scripts/measure-orb.ts, never shipped, not part of the
// main glasses UI). It answers one question: does an animated orb slow the app down?
// 1. Sends a test pattern as Gray8 and as packed Gray4, so the script can read the byte layout back.
// 2. Times text updates (what every app page does) with no orb, then again while the orb animates.
// 3. Leaves the orb animating so the script can check, from two screenshots, that it really moves.

import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { orbPixels, toGray4, toGray8 } from './host/orb.ts'

const S = 96
const BOX = { x: 472, y: 8 }
const FRAME_MS = 160 // at most about 6 frames a second
const N = 30
const bridge = await waitForEvenAppBridge()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

const created = await bridge.createStartUpPageContainer(
  new CreateStartUpPageContainer({
    containerTotalNum: 2,
    textObject: [new TextContainerProperty({ xPosition: 0, yPosition: 0, width: 464, height: 288, containerID: 1, containerName: 'msg', content: 'Orb test', isEventCapture: 1 })],
    imageObject: [new ImageContainerProperty({ xPosition: BOX.x, yPosition: BOX.y, width: S, height: S, containerID: 2, containerName: 'orb' })],
  }),
)
console.log(`ORB created ${created}`)

const send = (data: Uint8Array) => bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: 2, containerName: 'orb', imageData: Array.from(data) }))
const say = (content: string) => bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: 1, containerName: 'msg', content }))

// 1. Pattern: pixel (0,0) and the block x 8..15, y 0..7. A swapped nibble order lights (1,0) instead of (0,0).
const pattern = new Float32Array(S * S)
pattern[0] = 1
for (let y = 0; y < 8; y++) for (let x = 8; x < 16; x++) pattern[y * S + x] = 1
for (const [name, bytes] of [['gray8', toGray8(pattern)], ['gray4', toGray4(pattern)]] as const) {
  const r = await send(bytes)
  console.log(`ORB pattern ${name} ${JSON.stringify(r)} ${bytes.length} ${BOX.x} ${BOX.y}`)
  await sleep(2500)
}

// The orb loop, paced like a real one would be: one frame in flight at a time, then a timer.
let running = false
let frames = 0
const frameMs: number[] = []
function startOrb() {
  running = true
  const t0 = performance.now()
  const frame = async () => {
    if (!running) return
    const s = performance.now()
    await send(toGray4(orbPixels(S, (s - t0) / 1000)))
    frameMs.push(performance.now() - s)
    frames++
    setTimeout(frame, Math.max(0, FRAME_MS - (performance.now() - s)))
  }
  void frame()
}

async function timeTextUpdates(label: string): Promise<number[]> {
  const ms: number[] = []
  for (let i = 0; i < N; i++) {
    const s = performance.now()
    await say(`Making your app...\n\n${label} ${i}`)
    ms.push(performance.now() - s)
    await sleep(100) // like a countdown or a reply, not a flood
  }
  return ms
}

// 2. Text updates alone, then with the orb running.
const alone = await timeTextUpdates('no orb')
startOrb()
const withOrb = await timeTextUpdates('with orb')
const raster: number[] = []
for (let i = 0; i < 20; i++) {
  const s = performance.now()
  toGray4(orbPixels(S, i / 10))
  raster.push(performance.now() - s)
}
console.log(`ORB result ${JSON.stringify({ size: S, bytes: (S * S) / 2, alone, withOrb, frameMs, frames, raster })}`)

// 3. Keep animating for the screenshot check.
await say('Making your app...\n\n"a shopping list for the weekend"')
await sleep(1500)
console.log('ORB done')
