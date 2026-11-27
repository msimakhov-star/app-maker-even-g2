// A tiny grey bitmap for the G2 image containers: one byte per pixel, row-major, 0 = black
// (see-through on the glasses). Pure TS, no DOM, so it runs in tests, the WebView and Node alike.
// The screen is 576 x 288; an image container is at most 288 x 144, so `tiles` cuts the full
// screen into at most four pieces and drops the empty ones (each tile costs ~170-200 ms on glass).

/**
 * The only tones drawn. Change them here. They come from the simulator's grey ramp (16 bands
 * 0-255): it shows about 10 levels and saturates from ~153, so a mid of 120 looked like bright.
 * Real glasses are not measured yet. Bright is kept for the line, marker and value only.
 */
export const TONE = { bright: 255, mid: 68, dim: 34, off: 0 } as const

export const SCREEN_W = 576
export const SCREEN_H = 288
export const TILE_W = 288
export const TILE_H = 144

export type Grey = { w: number; h: number; data: Uint8Array }
export type Rect = { x: number; y: number; w: number; h: number }
export type Point = { x: number; y: number }
export type Tile = { x: number; y: number; tile: Grey }

export function blank(w: number, h: number): Grey {
  return { w, h, data: new Uint8Array(w * h) }
}

/** Sets one pixel; anything outside the bitmap is ignored (x and y are checked on their own). */
export function px(g: Grey, x: number, y: number, v: number): void {
  x = Math.round(x)
  y = Math.round(y)
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return
  g.data[y * g.w + x] = v
}

export function get(g: Grey, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return 0
  return g.data[y * g.w + x] ?? 0
}

/** Bresenham line. Thickness 2 also paints the pixel below (flat lines) or right (steep lines). */
export function line(g: Grey, x0: number, y0: number, x1: number, y1: number, v: number, thick: 1 | 2 = 1): void {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1)
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1
  const steep = -dy > dx
  let err = dx + dy
  for (;;) {
    px(g, x0, y0, v)
    if (thick === 2) {
      if (steep) px(g, x0 + 1, y0, v)
      else px(g, x0, y0 + 1, v)
    }
    if (x0 === x1 && y0 === y1) break
    const e2 = 2 * err
    if (e2 >= dy) { err += dy; x0 += sx }
    if (e2 <= dx) { err += dx; y0 += sy }
  }
}

export function fillRect(g: Grey, x: number, y: number, w: number, h: number, v: number): void {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(g, x + i, y + j, v)
}

/** A 1 px outline whose outer edge is exactly the rect. */
export function rect(g: Grey, x: number, y: number, w: number, h: number, v: number): void {
  if (w <= 0 || h <= 0) return
  line(g, x, y, x + w - 1, y, v)
  line(g, x, y + h - 1, x + w - 1, y + h - 1, v)
  line(g, x, y, x, y + h - 1, v)
  line(g, x + w - 1, y, x + w - 1, y + h - 1, v)
}

/** Angle of (dx, dy) measured clockwise from 12 o'clock, in turns (0 to <1). */
function turnsFromTop(dx: number, dy: number): number {
  const a = Math.atan2(dx, -dy) / (2 * Math.PI)
  return a < 0 ? a + 1 : a
}

/**
 * A thick arc: every pixel whose centre lies between radius `r - thick` and `r` and whose angle
 * (clockwise from 12 o'clock, in turns) is in [from, to). from 0, to 1 is a full ring.
 */
export function arc(g: Grey, cx: number, cy: number, r: number, from: number, to: number, v: number, thick = 1): void {
  const rIn = r - thick
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy
      const d = Math.hypot(dx, dy)
      if (d > r || d <= rIn) continue
      const t = turnsFromTop(dx, dy)
      if (t >= from && t < to) px(g, x, y, v)
    }
  }
}

export function circle(g: Grey, cx: number, cy: number, r: number, v: number, thick = 1): void {
  arc(g, cx, cy, r, 0, 1, v, thick)
}

/** Fills the area under a polyline (points sorted by x) down to `bottom` (inclusive). */
export function fillBelow(g: Grey, points: readonly Point[], bottom: number, v: number): void {
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k]!, b = points[k + 1]!
    const x0 = Math.round(a.x), x1 = Math.round(b.x)
    for (let x = x0; x <= x1; x++) {
      const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0)
      const y = Math.round(a.y + (b.y - a.y) * t)
      for (let yy = y; yy <= bottom; yy++) px(g, x, yy, v)
    }
  }
}

/** Copies a w x h window out of a bitmap. */
export function crop(g: Grey, x: number, y: number, w: number, h: number): Grey {
  const out = blank(w, h)
  for (let j = 0; j < h; j++) {
    const row = (y + j) * g.w + x
    out.data.set(g.data.subarray(row, row + w), j * w)
  }
  return out
}

/**
 * Splits a 576 x 288 screen bitmap into the 2 x 2 grid of 288 x 144 cells and returns only the
 * cells with any lit pixel. Each cell is cropped to the box around its lit pixels, so a tile never
 * covers screen space it does not use (text containers can sit there) and sends fewer bytes.
 * The crop keeps x and width on multiples of 8.
 */
export function tiles(screen: Grey): Tile[] {
  const out: Tile[] = []
  for (let cy = 0; cy < screen.h; cy += TILE_H) {
    for (let cx = 0; cx < screen.w; cx += TILE_W) {
      const cw = Math.min(TILE_W, screen.w - cx), ch = Math.min(TILE_H, screen.h - cy)
      let x0 = cw, y0 = ch, x1 = -1, y1 = -1
      for (let j = 0; j < ch; j++) {
        for (let i = 0; i < cw; i++) {
          if (!screen.data[(cy + j) * screen.w + cx + i]) continue
          if (i < x0) x0 = i
          if (i > x1) x1 = i
          if (j < y0) y0 = j
          if (j > y1) y1 = j
        }
      }
      if (x1 < 0) continue
      // Widths stay a multiple of 8 (the cell is 288 = 36 x 8) in case the glass packs pixels.
      x0 -= x0 % 8
      x1 = Math.min(cw - 1, x1 + 7 - ((x1 - x0) % 8))
      out.push({ x: cx + x0, y: cy + y0, tile: crop(screen, cx + x0, cy + y0, x1 - x0 + 1, y1 - y0 + 1) })
    }
  }
  return out
}

/** The bytes `ImageRawDataUpdate.imageData` takes: one grey byte per pixel, row-major. */
export function toBytes(tile: Grey): number[] {
  return Array.from(tile.data)
}
