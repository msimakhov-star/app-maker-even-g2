// The thinking orb on the phone page: the same vendored thinking-orbs engine as the glasses, drawn
// with its own canvas painter. Runs only while something is in progress, and stands still for
// people who ask the system for reduced motion.

import { resolvePreset } from './vendor/thinking-orbs/presets.ts'
import { MODE_FRAMES } from './vendor/thinking-orbs/engine/registry.ts'
import { paintFrame } from './vendor/thinking-orbs/engine/core.ts'
import { ORB_STATE } from './host/orb.ts'

/** Starts the orb on `canvas` (CSS size `size`, 20 or 64) and returns a function that stops it. */
export function startOrb(canvas: HTMLCanvasElement, size: 20 | 64 = 20): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  const dpr = Math.max(1, Math.round(globalThis.devicePixelRatio ?? 1))
  canvas.width = size * dpr
  canvas.height = size * dpr
  canvas.style.width = canvas.style.height = `${size}px`
  const { mode, speed, opts } = resolvePreset(ORB_STATE, size)
  const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const t0 = performance.now()
  let raf = 0
  const draw = (now: number) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size, size)
    paintFrame(ctx, MODE_FRAMES[mode](size, ((now - t0) / 1000) * speed, opts), true)
    if (!still) raf = requestAnimationFrame(draw)
  }
  draw(t0)
  return () => cancelAnimationFrame(raf)
}
