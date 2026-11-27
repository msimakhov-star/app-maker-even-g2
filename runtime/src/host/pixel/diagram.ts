// A box-and-arrow diagram laid out left to right: each node goes in the column of its longest
// path from a start node, in the order given within that column. Edges are straight when the two
// boxes share a row and bend once in the column gap when they do not. Everything stays inside the target rect.
import { TONE, line, px, rect, type Grey, type Rect } from './canvas.ts'
import { drawTextCentred, textHeight, textWidth } from './font.ts'

export type DiagramNode = { id: string; label: string }
export type DiagramEdge = { from: string; to: string }
export type Box = Rect & { id: string; col: number; row: number; scale: number }

const GAP = 30 // horizontal room between columns, for the arrows
const HEAD = 4 // arrowhead depth in pixels

/** Edges that close a cycle (found by a depth-first walk in node order); layout ignores them. */
function backEdges(nodes: readonly DiagramNode[], edges: readonly DiagramEdge[]): Set<DiagramEdge> {
  const out = new Map<string, DiagramEdge[]>(nodes.map(n => [n.id, []]))
  for (const e of edges) if (out.has(e.to)) out.get(e.from)?.push(e)
  const state = new Map<string, 1 | 2>() // 1 = on the walk, 2 = finished
  const back = new Set<DiagramEdge>()
  const walk = (id: string): void => {
    state.set(id, 1)
    for (const e of out.get(id) ?? []) {
      const s = state.get(e.to)
      if (s === 1) back.add(e)
      else if (s === undefined) walk(e.to)
    }
    state.set(id, 2)
  }
  for (const n of nodes) if (!state.has(n.id)) walk(n.id)
  return back
}

/** Columns by longest path from a node with no incoming edge; edges that close a cycle are ignored. */
function columns(nodes: readonly DiagramNode[], edges: readonly DiagramEdge[]): Map<string, number> {
  const col = new Map(nodes.map(n => [n.id, 0]))
  const back = backEdges(nodes, edges)
  for (let pass = 0; pass < nodes.length; pass++) {
    let moved = false
    for (const e of edges) {
      const a = col.get(e.from), b = col.get(e.to)
      if (a === undefined || b === undefined || back.has(e)) continue
      if (b < a + 1) { col.set(e.to, a + 1); moved = true }
    }
    if (!moved) break
  }
  return col
}

/** Box positions for the nodes inside `r` (exported for tests and for callers that add text). */
export function layout(r: Rect, nodes: readonly DiagramNode[], edges: readonly DiagramEdge[]): Box[] {
  if (nodes.length === 0) return []
  const col = columns(nodes, edges)
  const cols = Math.max(...col.values()) + 1
  const perCol: number[] = new Array(cols).fill(0)
  const rowOf = new Map<string, number>()
  for (const n of nodes) {
    const c = col.get(n.id) ?? 0
    rowOf.set(n.id, perCol[c] ?? 0)
    perCol[c] = (perCol[c] ?? 0) + 1
  }
  const rows = Math.max(...perCol)
  const bw = Math.floor((r.w - GAP * (cols - 1)) / cols)
  const rh = Math.floor(r.h / rows)
  const bh = Math.min(40, rh - 12)
  return nodes.map(n => {
    const c = col.get(n.id) ?? 0, row = rowOf.get(n.id) ?? 0
    const scale = textWidth(n.label, 2) <= bw - 8 && textHeight(2) <= bh - 6 ? 2 : 1
    return { id: n.id, col: c, row, scale, w: bw, h: bh, x: r.x + c * (bw + GAP), y: r.y + row * rh + Math.floor((rh - bh) / 2) }
  })
}

type Dir = 'right' | 'left' | 'down' | 'up'

/** A filled arrowhead whose tip is at (x, y), pointing `dir`. */
function head(g: Grey, x: number, y: number, dir: Dir, v: number): void {
  for (let k = 0; k < HEAD; k++) {
    for (let s = -k; s <= k; s++) {
      if (dir === 'right') px(g, x - k, y + s, v)
      else if (dir === 'left') px(g, x + k, y + s, v)
      else if (dir === 'down') px(g, x + s, y - k, v)
      else px(g, x + s, y + k, v)
    }
  }
}

function arrow(g: Grey, a: Box, b: Box, v: number): void {
  const aMid = a.y + Math.floor(a.h / 2), bMid = b.y + Math.floor(b.h / 2)
  const bCx = b.x + Math.floor(b.w / 2)
  if (a.row === b.row && b.x > a.x) {
    const x0 = a.x + a.w + 1, x1 = b.x - 2
    line(g, x0, aMid, x1, aMid, v)
    head(g, x1, aMid, 'right', v)
  } else if (b.x > a.x) {
    // Out of the right side, a bend in the gap after the source column, then into the target's left side.
    const bend = a.x + a.w + Math.floor(GAP / 2)
    const x1 = b.x - 2
    line(g, a.x + a.w + 1, aMid, bend, aMid, v)
    line(g, bend, aMid, bend, bMid, v)
    line(g, bend, bMid, x1, bMid, v)
    head(g, x1, bMid, 'right', v)
  } else {
    // Backwards (or straight down a column): out of the bottom, along a channel under both boxes,
    // then up into the target's bottom. Rows keep at least 6 px free under each box for it.
    const aCx = a.x + Math.floor(a.w / 2)
    const channel = Math.max(a.y + a.h, b.y + b.h) + 4
    const ty = b.y + b.h + 1
    line(g, aCx, a.y + a.h + 1, aCx, channel, v)
    line(g, aCx, channel, bCx, channel, v)
    line(g, bCx, channel, bCx, ty, v)
    head(g, bCx, ty, 'up', v)
  }
}

/** Draws the diagram inside `r`: bright 1 px boxes with centred labels, mid-tone arrows. */
export function diagram(g: Grey, r: Rect, nodes: readonly DiagramNode[], edges: readonly DiagramEdge[]): Box[] {
  const boxes = layout(r, nodes, edges)
  const byId = new Map(boxes.map(b => [b.id, b]))
  for (const e of edges) {
    const a = byId.get(e.from), b = byId.get(e.to)
    if (a && b && a !== b) arrow(g, a, b, TONE.mid)
  }
  for (const b of boxes) {
    rect(g, b.x, b.y, b.w, b.h, TONE.bright)
    const n = nodes.find(m => m.id === b.id)
    if (n) drawTextCentred(g, b.x, b.y, b.w, b.h, n.label, TONE.bright, b.scale)
  }
  return boxes
}
