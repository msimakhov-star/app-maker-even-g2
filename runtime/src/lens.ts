// The phone page's "lens": a small mirror of what the glasses show right now. Pure, so it is
// tested without a DOM. It goes through renderPage, the same function that builds the bridge
// payload, so the mirror shows the same text, cut to the same budget, in the same boxes.

import type { View } from './host/display.ts'
import { renderPage } from './render.ts'

export interface LensBox {
  /** Position and size in glasses pixels (576 x 288). */
  x: number
  y: number
  w: number
  h: number
  kind: 'text' | 'list'
  /** A text box has one entry (it may hold line breaks); a list has one per row. */
  lines: string[]
  /** The box that takes the wearer's gestures. */
  input: boolean
}

export function lensBoxes(view: View): LensBox[] {
  const r = renderPage(view.page, view.state ?? {}, view.hostMenu ?? [])
  const box = (c: { xPosition?: number; yPosition?: number; width?: number; height?: number; isEventCapture?: number }) => ({
    x: c.xPosition ?? 0,
    y: c.yPosition ?? 0,
    w: c.width ?? 0,
    h: c.height ?? 0,
    input: c.isEventCapture === 1,
  })
  const texts = r.textObject.map((t): LensBox => ({ ...box(t), kind: 'text', lines: [t.content ?? ''] }))
  const lists = r.listObject.map((l): LensBox => ({ ...box(l), kind: 'list', lines: [...(l.itemContainer?.itemName ?? [])] }))
  // Drawn top to bottom, left to right, so the page reads in the order the wearer sees it.
  return [...texts, ...lists].sort((a, b) => a.y - b.y || a.x - b.x)
}
