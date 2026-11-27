// The "thinking" orb for the glasses: the thinking-orbs engine (vendored, MIT) gives the dots of
// one instant, and this file turns them into grey pixels the glasses' image container takes.
// No canvas and no DOM, so a test can check the bytes without a browser or glasses.

import { resolvePreset } from '../vendor/thinking-orbs/presets.ts'
import { MODE_FRAMES } from '../vendor/thinking-orbs/engine/registry.ts'
import type { OrbState } from '../vendor/thinking-orbs/types.ts'

/** The state the glasses show while the server makes an app: particles on tilted orbits. */
export const ORB_STATE: OrbState = 'working'

/**
 * One instant of the orb as brightness per pixel, 0 (off) to 1 (full), row by row.
 * The display is light on black, so the engine's ink is mirrored (1 - white), as its dark theme does.
 */
export function orbPixels(size: number, seconds: number, state: OrbState = ORB_STATE): Float32Array {
  // The 64 px preset is the detailed one; the engine scales dot radii to `size` itself.
  const { mode, speed, opts } = resolvePreset(state, 64)
  const frame = MODE_FRAMES[mode](size, seconds * speed, opts)
  const px = new Float32Array(size * size)
  for (const d of frame.dots) {
    const ink = 1 - Math.min(1, Math.max(0, d.white))
    // A dot under half a pixel would vanish or flicker: draw it half a pixel wide and fade it by
    // its true area instead, so small far dots stay faint rather than gone.
    const r = Math.max(0.5, d.r)
    const fade = d.r < 0.5 ? (d.r / 0.5) ** 2 : 1
    const alpha = (d.a ?? 1) * fade
    const x0 = Math.max(0, Math.floor(d.x - r - 1))
    const x1 = Math.min(size - 1, Math.ceil(d.x + r + 1))
    const y0 = Math.max(0, Math.floor(d.y - r - 1))
    const y1 = Math.min(size - 1, Math.ceil(d.y + r + 1))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        // Pixel centre distance; a one-pixel soft edge stands in for anti-aliasing.
        const dist = Math.hypot(x + 0.5 - d.x, y + 0.5 - d.y)
        const cover = Math.min(1, Math.max(0, r + 0.5 - dist))
        if (cover <= 0) continue
        const a = cover * alpha
        const i = y * size + x
        // Dots arrive far to near, so "over" compositing keeps near dots on top, like the canvas.
        px[i] = px[i]! * (1 - a) + ink * a
      }
  }
  return px
}

/** One byte per pixel, 0 to 255 (the SDK's raw Gray8 form). */
export function toGray8(px: Float32Array): Uint8Array {
  const out = new Uint8Array(px.length)
  for (let i = 0; i < px.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, px[i]!)) * 255)
  return out
}

/**
 * Two pixels per byte, 16 levels each (the SDK's packed Gray4 form, half the bytes over Bluetooth).
 * The left pixel goes in the high four bits: read back from a simulator screenshot
 * (npm run measure:orb -w runtime). Not checked on real glasses.
 */
export function toGray4(px: Float32Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(px.length / 2))
  for (let i = 0; i < px.length; i++) {
    const v = Math.round(Math.min(1, Math.max(0, px[i]!)) * 15)
    out[i >> 1]! |= i & 1 ? v : v << 4
  }
  return out
}
