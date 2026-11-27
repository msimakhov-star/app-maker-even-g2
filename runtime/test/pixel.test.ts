// The pixel renderer for image tiles (host/pixel): bitmap, tiles, font, charts and diagrams.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCREEN_H, SCREEN_W, TONE, blank, fillRect, get, line, tiles, toBytes, type Grey, type Rect } from '../src/host/pixel/canvas.ts'
import { GLYPHS, drawText, textWidth } from '../src/host/pixel/font.ts'
import { areaChart, bars, metric, ring, ringGeometry } from '../src/host/pixel/charts.ts'
import { diagram } from '../src/host/pixel/diagram.ts'

/** True when every lit pixel of `g` lies inside `r`. */
function litOnlyInside(g: Grey, r: Rect): boolean {
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (get(g, x, y) && (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h)) return false
    }
  }
  return true
}

const litCount = (g: Grey) => g.data.reduce((n, v) => n + (v ? 1 : 0), 0)

test('a full screen splits into four 288 x 144 tiles of raw grey bytes', () => {
  const g = blank(SCREEN_W, SCREEN_H)
  fillRect(g, 0, 0, SCREEN_W, SCREEN_H, TONE.mid)
  const t = tiles(g)
  assert.deepEqual(t.map(k => [k.x, k.y, k.tile.w, k.tile.h]), [[0, 0, 288, 144], [288, 0, 288, 144], [0, 144, 288, 144], [288, 144, 288, 144]])
  const bytes = toBytes(t[0]!.tile)
  assert.equal(bytes.length, 288 * 144)
  assert.ok(bytes.every(b => b === TONE.mid))
})

test('empty cells are dropped and a lit cell is cropped to a multiple of 8 wide', () => {
  const g = blank(SCREEN_W, SCREEN_H)
  assert.deepEqual(tiles(g), [])
  fillRect(g, 300, 20, 10, 5, TONE.bright) // only in the top-right cell
  const t = tiles(g)
  assert.equal(t.length, 1)
  const k = t[0]!
  assert.equal(k.y, 20)
  assert.equal(k.tile.h, 5)
  assert.ok(k.x <= 300 && k.x + k.tile.w >= 310)
  assert.equal(k.x % 8, 0)
  assert.equal(k.tile.w % 8, 0)
  assert.ok(k.tile.w <= 288 && k.tile.h <= 144)
  assert.equal(get(k.tile, 300 - k.x, 0), TONE.bright)
})

test('a line hits both end pixels, and pixels off the bitmap do not wrap to the next row', () => {
  for (const [x0, y0, x1, y1] of [[3, 4, 40, 17], [40, 2, 5, 30], [10, 10, 10, 25], [2, 9, 50, 9]] as const) {
    const g = blank(64, 32)
    line(g, x0, y0, x1, y1, TONE.bright)
    assert.equal(get(g, x0, y0), TONE.bright)
    assert.equal(get(g, x1, y1), TONE.bright)
  }
  const g = blank(16, 4)
  line(g, 10, 1, 30, 1, TONE.bright)
  assert.equal(get(g, 0, 2), 0)
  assert.equal(litCount(g), 6)
})

test('every font glyph is 5 x 7 and the required characters are all there', () => {
  for (const [ch, rows] of Object.entries(GLYPHS)) {
    assert.equal(rows.length, 7, ch)
    for (const row of rows) assert.match(row, /^[.#]{5}$/, ch)
  }
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:%/-+$<>()!?') assert.ok(GLYPHS[ch], `missing ${JSON.stringify(ch)}`)
  const shapes = Object.entries(GLYPHS).filter(([ch]) => ch !== ' ').map(([, rows]) => rows.join(''))
  assert.equal(new Set(shapes).size, shapes.length, 'two glyphs look the same')
})

test('font width is 6 px per character minus the last gap, times the scale', () => {
  assert.equal(textWidth(''), 0)
  assert.equal(textWidth('A'), 5)
  assert.equal(textWidth('NOW'), 17)
  assert.equal(textWidth('55 MIN AGO', 2), 118)
  assert.equal(textWidth('abc', 3), textWidth('ABC', 3))
  const g = blank(40, 10)
  drawText(g, 0, 0, 'nOw', TONE.bright)
  const h = blank(40, 10)
  drawText(h, 0, 0, 'NOW', TONE.bright)
  assert.deepEqual(g.data, h.data)
  for (let y = 0; y < 10; y++) for (let x = 17; x < 40; x++) assert.equal(get(g, x, y), 0)
})

test('the ring lights the progress share of its band, clockwise from 12 o\'clock', () => {
  for (const p of [0.25, 0.72, 1]) {
    const r: Rect = { x: 20, y: 10, w: 120, h: 120 }
    const g = blank(160, 140)
    ring(g, r, p, 'REST')
    const { cx, cy, r: rad, thick } = ringGeometry(r)
    let band = 0, bright = 0
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
        if (d > rad || d <= rad - thick) continue
        band++
        if (get(g, x, y) === TONE.bright) bright++
      }
    }
    assert.ok(Math.abs(bright / band - p) < 0.02, `p=${p} got ${bright / band}`)
    assert.ok(litOnlyInside(g, r))
  }
  const g = blank(160, 140)
  ring(g, { x: 20, y: 10, w: 120, h: 120 }, 0.1)
  assert.equal(get(g, 82, 12), TONE.bright) // just right of 12 o'clock
  assert.equal(get(g, 77, 12), TONE.dim) // just left of it is still track
})

test('the area chart, bars and metric stay inside their rects', () => {
  const values = [1.2, 3.4, 2.2, 4.7, 0, 2.9, 6.1, 4.7]
  const r: Rect = { x: 10, y: 6, w: 268, h: 132 }
  const g = blank(SCREEN_W, SCREEN_H)
  areaChart(g, r, values, { title: 'CPU IN USE 4.7%', xLeft: '55 MIN AGO', xRight: 'NOW', yLabel: '10%', max: 10 })
  assert.ok(litOnlyInside(g, r))
  assert.ok(litCount(g) > 500)
  // The latest value carries the bright marker at the right edge of the plot.
  assert.ok([...Array(r.h).keys()].some(j => get(g, r.x + r.w - 1, r.y + j) === TONE.bright))

  const over = blank(SCREEN_W, SCREEN_H)
  areaChart(over, r, [50, -3, 20], { max: 10 }) // values beyond the scale are clamped
  assert.ok(litOnlyInside(over, r))

  const b = blank(SCREEN_W, SCREEN_H)
  const br: Rect = { x: 300, y: 150, w: 250, h: 100 }
  bars(b, br, [3, 5, 2, 7, 6, 4, 8], { labels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'] })
  assert.ok(litOnlyInside(b, br))

  const nb = blank(SCREEN_W, SCREEN_H)
  const nbr: Rect = { x: 0, y: 44, w: 280, h: 100 } // ends on the tile row boundary
  bars(nb, nbr, [3, 5, 2])
  assert.ok(litOnlyInside(nb, nbr))
  assert.equal(tiles(nb).length, 1)

  const low = blank(SCREEN_W, SCREEN_H)
  areaChart(low, r, [4, 2, 0]) // no x labels, latest value at the baseline
  assert.ok(litOnlyInside(low, r))

  const m = blank(SCREEN_W, SCREEN_H)
  const mr: Rect = { x: 0, y: 0, w: 120, h: 40 }
  metric(m, mr, 'STEPS', '12,408')
  assert.ok(litOnlyInside(m, mr))
})

test('a label that does not fit at 2x is dropped, never drawn at 1x', () => {
  const g = blank(64, 64)
  metric(g, { x: 0, y: 0, w: 60, h: 40 }, 'TEMPERATURE', '21')
  for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) assert.notEqual(get(g, x, y), TONE.mid)
  const b = blank(100, 60)
  bars(b, { x: 0, y: 0, w: 100, h: 60 }, [1, 2, 3], { labels: ['MON', 'TUE', 'WED'] })
  for (let x = 0; x < 100; x++) assert.equal(get(b, x, 59), TONE.mid) // the baseline is the last row: no label row
})

test('a diagram lays four nodes out left to right inside its rect', () => {
  const g = blank(SCREEN_W, SCREEN_H)
  const r: Rect = { x: 8, y: 60, w: 560, h: 80 }
  const names = ['VOICE', 'SERVER', 'SPEC', 'GLASSES']
  const nodes = names.map(n => ({ id: n, label: n }))
  const edges = names.slice(1).map((n, i) => ({ from: names[i]!, to: n }))
  const boxes = diagram(g, r, nodes, edges)
  assert.deepEqual(boxes.map(b => b.col), [0, 1, 2, 3])
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i]!.x > boxes[i - 1]!.x + boxes[i - 1]!.w)
  assert.ok(boxes.every(b => b.scale === 2))
  assert.ok(litOnlyInside(g, r))
  // A branch puts two nodes in one column on two rows, joined by an L-shaped arrow.
  const h = blank(SCREEN_W, SCREEN_H)
  const branch = diagram(h, { x: 0, y: 0, w: 576, h: 144 }, [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }], [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }])
  assert.deepEqual(branch.map(b => [b.col, b.row]), [[0, 0], [1, 0], [1, 1]])
  // A cycle back to the start does not push columns out; its arrow runs under the boxes.
  const loop = blank(SCREEN_W, SCREEN_H)
  const cyc = diagram(loop, { x: 0, y: 0, w: 576, h: 144 }, [{ id: 'a', label: 'ASK' }, { id: 'b', label: 'LIST' }, { id: 'c', label: 'TIMER' }, { id: 'd', label: 'SEND' }],
    [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'd', to: 'a' }])
  assert.deepEqual(cyc.map(b => b.col), [0, 1, 1, 2])
  // Arrows (mid tone) never cross a box, labels included.
  for (const [img, bs] of [[h, branch], [loop, cyc]] as const) for (const b of bs) {
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) assert.notEqual(get(img, x, y), TONE.mid, `arrow inside ${b.id} at ${x},${y}`)
  }
})
