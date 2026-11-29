// Big numbers: a made app's text container that shows only one number ("{count}", "{left:mmss}")
// is drawn as big pixel digits in an image tile, with no change to the app spec. The text
// container stays (same id, still takes the input) with content ' ', and the tile sits over it:
// the simulator showed the digits on top and swipes still reaching the text container.

import { ImageContainerProperty, TextContainerProperty } from '@evenrealities/even_hub_sdk'
import { LIMITS, type AppSpec, type Page, type StateValue } from '@appmaker/shared'
import { TILE_H, TILE_W, TONE, blank, toBytes } from './canvas.ts'
import { GLYPHS, GLYPH_H, drawText, drawTextCentred, textWidth } from './font.ts'
import { strokeArc, strokeLine } from './stroke.ts'

/** The two switches. BIG_NUMBERS off draws every page exactly as before. */
export const BIG_NUMBERS = true
/** A countdown's number changes every second, and an image write per second is too costly on
 * Bluetooth (one tile is ~170-200 ms on glass), so a countdown stays text unless this is on. */
export const BIG_COUNTDOWN = false
/** A countdown's number drawn as thin digits inside a ring that empties as the time runs out. One
 * image write a second in place of one text write: the cost BIG_COUNTDOWN avoids, taken on purpose
 * for the one screen that is all about time. Not measured on real glasses yet. */
export const TIMER_RING = true
/** "Me {me} - {sam} Sam": the two numbers big, the names small over them, the leader bright. */
export const SCOREBOARD = true

export interface BigSwitches {
  numbers: boolean
  countdown: boolean
  timerRing?: boolean
  scoreboard?: boolean
}
export const SWITCHES: BigSwitches = { numbers: BIG_NUMBERS, countdown: BIG_COUNTDOWN, timerRing: TIMER_RING, scoreboard: SCOREBOARD }

/** The digits are the 5 x 7 pixel font (font.ts), each font pixel a square block this many pixels
 * wide. Scale 3 is hardly bigger than the system font's, so a tile is not worth its cost below it. */
export const MIN_SCALE = 3
/** The largest block, whatever the box: a number is read at a glance, it does not fill the lens.
 * The 5 x 7 font at the box's own scale (19) gave 133 px digits with 19 px strokes: too heavy. */
export const MAX_SCALE = 5
/** Digit heights in pixels at those scales. */
export const MIN_SIZE = MIN_SCALE * GLYPH_H
export const MAX_SIZE = MAX_SCALE * GLYPH_H
/** The docs: at most 4 image containers per page. */
export const MAX_IMAGES = 4
/** SDK range for an image container side: 20 to 288 wide, 20 to 144 high. */
const MIN_SIDE = 20

/** One tile of big digits: where it is, and what it shows. Position and size are the page's shape;
 * text and scale are only the bytes, so a number change is one image write, never a rebuild. */
export interface BigNumber {
  containerID: number
  containerName: string
  x: number
  y: number
  w: number
  h: number
  text: string
  /** Digit height in pixels: always a whole number of font rows (GLYPH_H x scale). */
  size: number
  /** What the tile draws. Absent: the number in `text`. */
  art?: TimerArt | ScoreArt
  /** Everything the bytes depend on: display.ts skips a write when it equals what the glasses show. */
  key: string
}

/** The time in `text` inside a ring; `left` is the share of the time left (0-1). */
export interface TimerArt {
  kind: 'timer'
  left: number
}

/** Two scores side by side with their names. */
export interface ScoreArt {
  kind: 'score'
  a: string
  b: string
  nameA: string
  nameB: string
}

const WHOLE_REF = /^\s*\{([a-zA-Z_][a-zA-Z0-9_]*)(:mmss)?\}\s*$/
/** "Me {me} - {sam} Sam": an optional name, a number key, a dash, a number key, an optional name.
 * Not a colon: "{m}:{s}" is a time, not a score. */
const SCORE = /^\s*([^{}\n]*?)\s*\{([a-zA-Z_][a-zA-Z0-9_]*)\}\s*[-\u2013]\s*\{([a-zA-Z_][a-zA-Z0-9_]*)\}\s*([^{}\n]*?)\s*$/
/** A name drawn over a score: short, and only characters the 5 x 7 font has. Anything else keeps the
 * line as text, so no word of it is lost. */
const NAME_CHARS = 10
const drawableName = (n: string) => n.length <= NAME_CHARS && [...n.toUpperCase()].every(ch => ch in GLYPHS)
/** Ring diameter range for a timer: below MIN the digits inside are too small, above MAX it fills the lens. */
const RING_MIN = 64
const RING_MAX = 120

/** What the spec says about its number keys, for the ring's full length and the scoreboard rule.
 * The page and the state alone cannot tell a score from "Day {d} - {kg} kg", or a timer reopened at
 * 6 of 30 from one of 6. */
export interface SpecFacts {
  /** The spec's starting state. */
  start: Record<string, StateValue>
  /** Every number a `set` action puts into a key, by key. */
  sets: Record<string, number[]>
  /** Keys an `add` action raises (by more than 0). */
  raised: Set<string>
}

const factsCache = new WeakMap<object, SpecFacts>()
/** Walks every action list of the spec once (cached per spec object). */
export function specFacts(spec: Pick<AppSpec, 'state' | 'pages'>): SpecFacts {
  const hit = factsCache.get(spec)
  if (hit) return hit
  const facts: SpecFacts = { start: spec.state, sets: {}, raised: new Set() }
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk)
    if (!v || typeof v !== 'object') return
    const a = v as { do?: unknown; key?: unknown; to?: unknown; by?: unknown }
    if (a.do === 'set' && typeof a.key === 'string' && typeof a.to === 'number') (facts.sets[a.key] ??= []).push(a.to)
    if (a.do === 'add' && typeof a.key === 'string' && typeof a.by === 'number' && a.by > 0) facts.raised.add(a.key)
    Object.values(v).forEach(walk)
  }
  walk(spec.pages)
  factsCache.set(spec, facts)
  return facts
}

/** The timer's full length from the spec: the smallest start value (a `set` above 0, or the starting
 * state) that is at least the value now. Undefined when the spec gives none, or the value is above
 * all of them (a "+10 s" action). */
export function specTotal(facts: SpecFacts | undefined, key: string, v: number): number | undefined {
  if (!facts) return undefined
  const s = facts.start[key]
  const starts = [...(facts.sets[key] ?? []), ...(typeof s === 'number' ? [s] : [])].filter(n => n > 0 && n >= v)
  return starts.length ? Math.min(...starts) : undefined
}

/** The timer's full length on this page, chosen when the value is first seen or goes up (a start, a
 * "+10 s"), then held while it counts down: asked again each tick, the spec's 30 would refill a ring
 * that a "+10 s" took to 40 the moment it passed 30. */
const totals = new WeakMap<Page, Map<string, { total: number; last: number }>>()
function timerShare(page: Page, key: string, v: number, facts?: SpecFacts): number {
  let m = totals.get(page)
  if (!m) totals.set(page, (m = new Map()))
  const t = m.get(key)
  if (!t || v > t.last) {
    const total = Math.max(1, specTotal(facts, key, v) ?? v)
    m.set(key, { total, last: v })
    return Math.max(0, Math.min(1, v / total))
  }
  t.last = v
  return Math.max(0, Math.min(1, v / t.total))
}
const NUMBER = /^-?\d+(:\d+)?$/

/** A real score: two different keys that both start at 0 and both go up with an `add`. Without the
 * spec (no facts) nothing is a score. "Day {d} - {kg} kg" (day 1, 80 kg, set by voice) stays text. */
export function isScore(facts: SpecFacts | undefined, ka: string, kb: string): boolean {
  return !!facts && ka !== kb && [ka, kb].every(k => facts.start[k] === 0 && facts.raised.has(k))
}

/** The state key when the whole text is one plain or :mmss reference, else undefined. */
export function wholeRefKey(text: string): string | undefined {
  return WHOLE_REF.exec(text)?.[1]
}

/** Largest digit height (up to MAX_SIZE, a whole scale) at which `text` fits in w x h, or 0 when none does. */
export function fitSize(text: string, w: number, h: number): number {
  let s = Math.min(MAX_SCALE, Math.floor(h / GLYPH_H))
  while (s > 0 && textWidth(text, s) > w) s--
  return s * GLYPH_H
}

/** The tile for one text container's box: as big as the box inside its padding (capped at one
 * tile), centred. Width stays a multiple of 8 in case the glass packs pixels (canvas.ts). */
function tileFor(t: TextContainerProperty): { x: number; y: number; w: number; h: number } {
  const pad = t.paddingLength ?? 0
  const bx = t.xPosition ?? 0, by = t.yPosition ?? 0, bw = t.width ?? 0, bh = t.height ?? 0
  const w = Math.min(TILE_W, Math.floor((bw - 2 * pad) / 8) * 8)
  const h = Math.min(TILE_H, bh - 2 * pad)
  return { x: bx + Math.floor((bw - w) / 2), y: by + Math.floor((bh - h) / 2), w, h }
}

interface Rendered {
  containerTotalNum: number
  textObject: TextContainerProperty[]
}

/**
 * Turns qualifying text containers of an already rendered page into big-number tiles. Returns
 * null when none qualifies, so the caller keeps its render exactly as it was. A container
 * qualifies when its whole text is one {key} or {key:mmss}, the value looks like a number or
 * m:ss, and the digits fit its box at MIN_SIZE or more; at most MAX_IMAGES per page.
 */
export function bigNumbers(
  page: Page,
  state: Record<string, StateValue>,
  rendered: Rendered,
  switches: BigSwitches = SWITCHES,
  facts?: SpecFacts,
): { textObject: TextContainerProperty[]; imageObject: ImageContainerProperty[]; bigNumbers: BigNumber[]; containerTotalNum: number } | null {
  if (!switches.numbers) return null
  const ids = new Set(page.containers.map(c => c.id))
  const found: BigNumber[] = []
  let nextId = rendered.containerTotalNum
  const textObject = rendered.textObject.map(t => {
    if (found.length >= MAX_IMAGES) return t
    const c = page.containers.find(c => c.id === t.containerName)
    if (!c || c.type !== 'text') return t
    const tile = tileFor(t)
    if (tile.w < MIN_SIDE || tile.h < MIN_SIDE) return t
    const art = artFor(page, c.text, state, t.content ?? '', tile, switches, facts)
    if (!art) return t
    const containerID = nextId + 1
    const containerName = `big${containerID}`
    // A spec id could be "big9"; names must be unique on a page, so that container stays text.
    if (ids.has(containerName) || containerName.length > LIMITS.containerIdChars) return t
    nextId = containerID
    found.push({ containerID, containerName, ...art.box, text: art.text, size: art.size, ...(art.art ? { art: art.art } : {}), key: art.key })
    // An empty string can render as nothing at all, so keep a space (as render.ts does).
    return new TextContainerProperty({ ...t, content: ' ' })
  })
  if (!found.length) return null
  const imageObject = found.map(
    b => new ImageContainerProperty({ xPosition: b.x, yPosition: b.y, width: b.w, height: b.h, containerID: b.containerID, containerName: b.containerName }),
  )
  return { textObject, imageObject, bigNumbers: found, containerTotalNum: nextId }
}

/** A big number is only digits, ':' and '-', so its zero can be the font's plain box (the O):
 * the font's slashed 0 keeps 0 and O apart in labels, and at this size the slash is only noise. */
export const plainZero = (text: string) => text.replaceAll('0', 'O')

type Box = { x: number; y: number; w: number; h: number }
type Found = { box: Box; text: string; size: number; art?: TimerArt | ScoreArt; key: string }

/** What a text container's tile shows, or undefined when it stays text. */
function artFor(page: Page, template: string, state: Record<string, StateValue>, content: string, tile: Box, sw: BigSwitches, facts?: SpecFacts): Found | undefined {
  const key = wholeRefKey(template)
  if (key !== undefined && key in state) {
    const text = content.trim()
    if (!NUMBER.test(text)) return undefined
    const isTimer = page.countdown?.key === key
    if (isTimer && sw.timerRing && !sw.countdown && typeof state[key] === 'number') {
      const d = Math.floor(Math.min(RING_MAX, tile.w, tile.h) / 8) * 8
      if (d < RING_MIN) return undefined
      // 0.75 of the ring's width: "10:00" (29 blocks) fits at scale 3 inside a 120 px ring, so a
      // long timer keeps its ring instead of turning into one at 9:59.
      const size = fitSize(text, Math.floor(d * 0.75), Math.floor(d * 0.34))
      if (size < MIN_SIZE) return undefined
      const left = timerShare(page, key, state[key] as number, facts)
      // The ring is centred where the text was; 40 steps of the arc, so it moves smoothly.
      const box = { x: tile.x + Math.floor((tile.w - d) / 2 / 8) * 8, y: tile.y + Math.floor((tile.h - d) / 2), w: d, h: d }
      return { box, text, size, art: { kind: 'timer', left }, key: `${text}|${Math.round(left * 40)}` }
    }
    if (isTimer && !sw.countdown) return undefined
    const size = fitSize(text, tile.w, tile.h)
    return size < MIN_SIZE ? undefined : { box: tile, text, size, key: text }
  }
  const m = sw.scoreboard ? SCORE.exec(template) : null
  if (!m) return undefined
  const [, nameA = '', ka = '', kb = '', nameB = ''] = m
  // A countdown changes every second: as a score tile that is a full-tile write a second.
  if (!sw.countdown && (page.countdown?.key === ka || page.countdown?.key === kb)) return undefined
  if (!isScore(facts, ka, kb)) return undefined
  const va = state[ka], vb = state[kb]
  if (typeof va !== 'number' || typeof vb !== 'number') return undefined
  if (!drawableName(nameA) || !drawableName(nameB)) return undefined
  const a = String(va), b = String(vb)
  const half = Math.floor(tile.w / 2) - 12
  const names = nameA || nameB ? LABEL_H + 8 : 0
  const size = Math.min(fitSize(a, half, tile.h - names), fitSize(b, half, tile.h - names))
  if (size < MIN_SIZE) return undefined
  return { box: tile, text: `${a} - ${b}`, size, art: { kind: 'score', a, b, nameA: nameA.toUpperCase(), nameB: nameB.toUpperCase() }, key: `${a}|${b}` }
}

/** Names over the scores: the 5 x 7 font at 2x. */
const LABEL_SCALE = 2
const LABEL_H = 7 * LABEL_SCALE

/** Frames of the draw-in, as shares of the drawing: three writes the first time a tile appears. */
export const DRAW_IN = [0.35, 0.7, 1] as const

/** The raw grey bytes for one tile, 0 (see-through) where nothing is drawn. `progress` below 1 is a
 * frame of the draw-in: the digits' top rows, and the ring's arc drawn that far. */
export function numberBytes(b: BigNumber, progress = 1): number[] {
  const g = blank(b.w, b.h)
  const art = b.art
  const scale = b.size / GLYPH_H
  const rows = Math.ceil(Math.max(0, Math.min(1, progress)) * GLYPH_H)
  const digits = (x: number, y: number, w: number, h: number, text: string, v = TONE.bright) => drawTextCentred(g, x, y, w, h, plainZero(text), v, scale, rows)
  if (!art) digits(0, 0, b.w, b.h, b.text)
  else if (art.kind === 'timer') {
    // The ring is as wide as one block of the digits, with square edges like them.
    const wid = Math.max(3, scale)
    const r = b.w / 2 - wid / 2 - 1
    strokeArc(g, b.w / 2, b.h / 2, r, 0, progress, 1, TONE.dim)
    // The bright arc is the time left, ending at 12 o'clock, so it shrinks the way a clock hand runs.
    const lit = art.left * progress
    strokeArc(g, b.w / 2, b.h / 2, r, 1 - lit, 1, wid, TONE.bright)
    digits(0, 0, b.w, b.h, b.text)
  } else {
    const half = b.w / 2
    const names = art.nameA || art.nameB ? LABEL_H + 8 : 0
    const top = Math.floor((b.h - names - b.size) / 2)
    const lead = Number(art.a) - Number(art.b)
    const name = (n: string, cx: number) => n && drawText(g, Math.round(cx - textWidth(n, LABEL_SCALE) / 2), top, n, TONE.mid, LABEL_SCALE)
    if (progress >= 0.35) name(art.nameA, half / 2), name(art.nameB, half + half / 2)
    // Both scores bright (real-glass grey is not measured); the leader gets a bar under its score.
    digits(0, top + names, half, b.size, art.a)
    digits(half, top + names, half, b.size, art.b)
    // The dash at the names' size: at the scores' size it is 5 blocks wide and touches them.
    drawTextCentred(g, half - 12, top + names, 24, b.size, '-', TONE.mid, LABEL_SCALE, rows)
    const barY = Math.min(b.h - 4, top + names + b.size + 6)
    const bar = (cx: number) => strokeLine(g, cx - 16, barY, cx + 16, barY, 3, TONE.bright)
    if (progress >= 1 && lead > 0) bar(half / 2)
    if (progress >= 1 && lead < 0) bar(half + half / 2)
  }
  return toBytes(g)
}
