// Small charts for the 576 x 288 screen bitmap. Each one draws only inside the rect it is given,
// labels included, so a caller can lay several out side by side and still cut clean tiles.
// Drawn once per page, not animated: an image tile costs ~170-200 ms on the glasses.
import { TONE, fillBelow, fillRect, line, arc, px, type Grey, type Point, type Rect } from './canvas.ts'
import { drawText, drawTextCentred, textHeight, textWidth } from './font.ts'

/** Plain label for a number: "4.7", "45", "2.6K". */
export function shortNumber(v: number): string {
  const a = Math.abs(v)
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}K`
  if (a >= 100 || Number.isInteger(v)) return String(Math.round(v))
  return String(+v.toFixed(a >= 10 ? 1 : 2))
}

/** The largest text scale (1 to `most`) at which `text` fits `w` pixels. */
function fitScale(text: string, w: number, most: number): number {
  for (let s = most; s > 1; s--) if (textWidth(text, s) <= w) return s
  return 1
}

const MARK = 5 // side of the square marker on the latest point
/** Labels are never drawn below 2x (1x is unreadable on the lens); one that does not fit is dropped. */
export const LABEL_SCALE = 2
const LABEL_H = textHeight(LABEL_SCALE)
const labelW = (t: string) => textWidth(t, LABEL_SCALE)

export type AreaChartOptions = {
  /** Header drawn at the top of the rect, 2x when it fits. */
  title?: string
  /** Top of the y scale; default the largest value. */
  max?: number
  /** Label beside the top guide; default `shortNumber(max)`. */
  yLabel?: string
  /** Labels under the left and right ends of the x axis, e.g. "55 MIN AGO" and "NOW". */
  xLeft?: string
  xRight?: string
}

/** Line plus filled area, a dim guide at the top of the scale, axis labels and a square marker on the latest value. */
export function areaChart(g: Grey, r: Rect, values: readonly number[], o: AreaChartOptions = {}): void {
  let top = r.y
  if (o.title && labelW(o.title) <= r.w) {
    drawText(g, r.x, top, o.title, TONE.bright, LABEL_SCALE)
    top += LABEL_H + 6
  }
  const max = o.max ?? Math.max(1e-9, ...values)
  // The y label is dropped when it would take more than a quarter of the width.
  const yLabel = o.yLabel ?? shortNumber(max)
  const showY = labelW(yLabel) <= r.w / 4
  const left = r.x + (showY ? labelW(yLabel) + 4 : 0)
  const right = r.x + r.w - 1 - Math.floor(MARK / 2)
  // The left x label is dropped first when the two do not fit side by side.
  const xRight = o.xRight && labelW(o.xRight) <= r.w ? o.xRight : undefined
  const xLeft = o.xLeft && labelW(o.xLeft) + (xRight ? labelW(xRight) + 8 : 0) <= r.w - (left - r.x) ? o.xLeft : undefined
  const hasX = xLeft !== undefined || xRight !== undefined
  const bottom = r.y + r.h - 1 - (hasX ? LABEL_H + 3 : 0)
  const plotTop = top + Math.floor(MARK / 2)
  if (right <= left || bottom <= plotTop || values.length === 0) return

  if (showY) drawText(g, r.x, plotTop, yLabel, TONE.mid, LABEL_SCALE)
  for (let x = left; x <= right; x += 3) px(g, x, plotTop, TONE.dim) // dotted guide at max
  if (hasX) {
    if (xLeft) drawText(g, left, r.y + r.h - LABEL_H, xLeft, TONE.mid, LABEL_SCALE)
    if (xRight) drawText(g, r.x + r.w - labelW(xRight), r.y + r.h - LABEL_H, xRight, TONE.mid, LABEL_SCALE)
  }

  const n = values.length
  const pts: Point[] = values.map((v, i) => {
    const t = Math.max(0, Math.min(1, v / max))
    return { x: n === 1 ? right : Math.round(left + ((right - left) * i) / (n - 1)), y: Math.round(bottom - t * (bottom - plotTop)) }
  })
  fillBelow(g, pts, bottom, TONE.dim)
  for (let k = 0; k + 1 < pts.length; k++) line(g, pts[k]!.x, pts[k]!.y, pts[k + 1]!.x, pts[k + 1]!.y, TONE.bright)
  line(g, left, bottom, right, bottom, TONE.mid) // baseline
  const last = pts[pts.length - 1]!
  const half = Math.floor(MARK / 2)
  const markY = Math.min(r.y + r.h - MARK, Math.max(plotTop - half, last.y - half))
  fillRect(g, last.x - half, markY, MARK, MARK, TONE.bright)
}

export type BarsOptions = {
  /** One short label under each bar (e.g. day initials). */
  labels?: readonly string[]
  max?: number
  /** Bar drawn mid with a bright label; the rest are dim. Default the last bar. -1 for none. */
  highlight?: number
}

export function bars(g: Grey, r: Rect, values: readonly number[], o: BarsOptions = {}): void {
  const n = values.length
  if (n === 0) return
  // The baseline sits one row under `bottom`, so leave room for it inside the rect.
  const n0 = Math.max(1, values.length)
  const gap0 = Math.max(2, Math.floor(r.w / n0 / 4))
  const bw0 = Math.floor((r.w - gap0 * (n0 - 1)) / n0)
  // Labels are dropped (all of them) when any is wider than its bar.
  const labels = o.labels && o.labels.every(l => labelW(l) <= bw0) ? o.labels : undefined
  const bottom = r.y + r.h - 1 - (labels ? LABEL_H + 4 : 1)
  const max = o.max ?? Math.max(1e-9, ...values)
  const gap = gap0, bw = bw0
  const used = bw * n + gap * (n - 1)
  const x0 = r.x + Math.floor((r.w - used) / 2)
  const hi = o.highlight ?? n - 1
  values.forEach((v, i) => {
    const h = Math.round(Math.max(0, Math.min(1, v / max)) * (bottom - r.y))
    const x = x0 + i * (bw + gap)
    fillRect(g, x, bottom - h + 1, bw, h, i === hi ? TONE.mid : TONE.dim)
    const lab = labels?.[i]
    if (lab) drawTextCentred(g, x, r.y + r.h - LABEL_H, bw, LABEL_H, lab, i === hi ? TONE.bright : TONE.mid, LABEL_SCALE)
  })
  line(g, r.x, bottom + 1, r.x + r.w - 1, bottom + 1, TONE.mid)
}

export type RingGeometry = { cx: number; cy: number; r: number; thick: number }

/** Where `ring` draws inside a rect (exported so tests can count its pixels). */
export function ringGeometry(r: Rect): RingGeometry {
  const rad = Math.floor(Math.min(r.w, r.h) / 2)
  return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, r: rad, thick: Math.max(4, Math.round(rad / 5)) }
}

/** Progress ring (0-1, clockwise from 12 o'clock) with the big percentage and a label inside. */
export function ring(g: Grey, r: Rect, progress: number, label?: string): void {
  const p = Math.max(0, Math.min(1, progress))
  const { cx, cy, r: rad, thick } = ringGeometry(r)
  arc(g, cx, cy, rad, 0, 1, TONE.dim, thick)
  arc(g, cx, cy, rad, 0, p, TONE.bright, thick)
  const pct = `${Math.round(p * 100)}%`
  // The largest scale (up to 5x) whose text block fits inside the hole with a 3 px margin.
  const room = rad - thick - 3
  const fits = (s: number, lab: string | undefined) =>
    Math.hypot(Math.max(textWidth(pct, s), lab ? labelW(lab) : 0) / 2, (textHeight(s) + (lab ? LABEL_H + 5 : 0)) / 2) <= room
  let s = 5
  while (s > 1 && !fits(s, label)) s--
  if (label && !fits(s, label)) {
    label = undefined // drop the label rather than draw it at 1x
    s = 5
    while (s > 1 && !fits(s, undefined)) s--
  }
  const labH = label ? LABEL_H + 5 : 0
  const blockH = textHeight(s) + labH
  const y = Math.round(cy - blockH / 2)
  drawText(g, Math.round(cx - textWidth(pct, s) / 2), y, pct, TONE.bright, s)
  if (label) drawText(g, Math.round(cx - labelW(label) / 2), y + textHeight(s) + 5, label, TONE.mid, LABEL_SCALE)
}

/** A label (2x, mid; dropped if it does not fit) over a big value (largest scale up to 4x that fits, bright). */
export function metric(g: Grey, r: Rect, label: string, value: string): void {
  const top = labelW(label) <= r.w ? LABEL_H + 4 : 0
  if (top) drawText(g, r.x, r.y, label, TONE.mid, LABEL_SCALE)
  const room = r.h - top
  let s = fitScale(value, r.w, 4)
  while (s > 1 && textHeight(s) > room) s--
  drawText(g, r.x, r.y + top, value, TONE.bright, s)
}
