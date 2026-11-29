// Lines and arcs for the tiles' art (the timer ring, the scoreboard's bar). Hard square edges, no
// grey fringe, so they sit with the pixel digits (font.ts) instead of looking drawn by another hand.
import type { Grey } from './canvas.ts'

/** A segment of width `wid` with round ends: a pixel is lit when its centre is inside it. */
function capsule(g: Grey, ax: number, ay: number, bx: number, by: number, wid: number, v: number): void {
  const r = wid / 2
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), x1 = Math.min(g.w - 1, Math.ceil(Math.max(ax, bx) + r + 1))
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), y1 = Math.min(g.h - 1, Math.ceil(Math.max(ay, by) + r + 1))
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
      if (Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) > Math.max(r, 0.5)) continue
      const i = y * g.w + x
      if (v > g.data[i]!) g.data[i] = v
    }
}

/** An arc of a circle: from and to are shares of a turn (0-1) clockwise from 12 o'clock. */
export function strokeArc(g: Grey, cx: number, cy: number, r: number, from: number, to: number, wid: number, v: number): void {
  if (to <= from) return
  const n = Math.max(2, Math.ceil((to - from) * 2 * Math.PI * r / 4))
  const at = (t: number) => {
    const a = (from + (to - from) * t) * 2 * Math.PI - Math.PI / 2
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const
  }
  let [px, py] = at(0)
  for (let i = 1; i <= n; i++) {
    const [x, y] = at(i / n)
    capsule(g, px, py, x, y, wid, v)
    ;[px, py] = [x, y]
  }
}

/** A straight stroke. */
export function strokeLine(g: Grey, x0: number, y0: number, x1: number, y1: number, wid: number, v: number): void {
  capsule(g, x0, y0, x1, y1, wid, v)
}
