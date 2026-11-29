// Made apps drawn in the host's card style (card.ts): a dim title on line 0, the body on the
// line grid, the gesture hints faint at the bottom. Only positions and tones change: the same
// containers, in the same order, with the same text, ids and input. The app format is untouched.
//
// The layout comes from the page template only, never from state, so a filled {status} or a
// growing count never moves a box, and the same page always gives the same styled object (the
// display only updates text in place when the page object is the same, display.ts).

import { LIMITS, refsIn, type Container, type Page, type StateValue } from '@appmaker/shared'
import { GRID, LIST_W, LIST_X, TONE, lineY, textHeight, type Tone } from './card.ts'
import { LOOK } from './look.ts'
import { SWITCHES, wholeRefKey } from './pixel/numbers.ts'

export interface StyledPage {
  page: Page
  /** Absent when the page is left as it is. */
  tones?: Record<string, Tone>
  padding?: 0
}

/** Rough pixel widths of the (proportional) system font, measured in the simulator: a 65-character
 * Carbonara step fits one 544 px line. Capitals and digits are wide, spaces and punctuation narrow;
 * anything else (accents, Cyrillic) counts as wide, so it is never estimated too short. */
const charWidth = (ch: string) => (/[A-Z0-9]/.test(ch) ? 11 : /[a-z]/.test(ch) ? 8.5 : ch === ' ' ? 6 : /[!-~]/.test(ch) ? 5 : 11)
/** Width a line may use before it is counted as wrapping. Below the box's 544 px on purpose: the
 * font widths are estimates and a wrap breaks at a word, so a box one line too tall only leaves
 * space, while one too short cuts text off. */
export const LINE_PX = 480
/** A first line up to this long is a title; longer only when it also holds gesture hints. */
export const TITLE_CHARS = 32
/** Gesture hints at the bottom take at most this many lines. */
export const MAX_HINT_LINES = 3
const HINT = /\b(tap|swipe|hold|menu|double)\b/i
/** A list's rows are 40 px; two grid lines hold one with room for its border. */
const LIST_MIN_LINES = 2
/** A block that shows a text or list value takes at least this many lines: the template counts a
 * {key} as its name, but "Step {n}: {step}" can fill to a long sentence. */
export const VALUE_MIN_LINES = 3

/** The kind of each state key, from the app's starting state (a key's kind never changes). */
export type Kinds = Record<string, StateValue>

/** True when the template shows a value that can be long: a text or list key (a list is joined), or a
 * key not in state. Numbers, :mmss, booleans and .length/.left/.done stay short. */
export function showsLongValue(text: string, kinds: Kinds): boolean {
  return refsIn(text).some(r => {
    if (r.prop || r.format) return false
    const v = kinds[r.key]
    return typeof v !== 'number' && typeof v !== 'boolean'
  })
}

/** Lines a template takes at full width: each of its lines, wrapped at LINE_PX. A {key} counts as
 * its own name, never its value, so the layout does not follow the state. */
export function templateLines(text: string): number {
  const width = (line: string) => [...line].reduce((w, ch) => w + charWidth(ch), 0)
  return text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(width(line) / LINE_PX)), 0)
}

const cache = new WeakMap<Page, StyledPage>()

/** The card-style version of a made app's page. Same input object, same output object. */
/** `on` false (LOOK.style, ?graphs=off) draws every made app exactly as before (stacked in equal slots, no tones, padding 4). */
export function styleAppPage(page: Page, kinds: Kinds = {}, on = LOOK.style): StyledPage {
  if (!on) return { page }
  let styled = cache.get(page)
  if (!styled) cache.set(page, (styled = build(page, kinds)))
  return styled
}

const hasLayout = (c: Container) => c.x !== undefined || c.y !== undefined || c.w !== undefined || c.h !== undefined

/** True when the page's own layout is only the default stack spelled out: every placed box full
 * width at x 0, in container order from top to bottom, no overlap, on screen. The LLM writes this
 * for most list pages (a 40 px title over the list); it says nothing a card does not say better.
 * A container without a layout may sit among them (it is stacked anyway). */
export function plainStack(cs: Container[]): boolean {
  let bottom = 0
  for (const c of cs) {
    if (!hasLayout(c)) continue
    if (c.x !== 0 || c.w !== LIMITS.screenWidth || c.y === undefined || c.h === undefined) return false
    if (c.y < bottom || c.h <= 0 || c.y + c.h > LIMITS.screenHeight) return false
    bottom = c.y + c.h
  }
  return true
}

function build(page: Page, kinds: Kinds): StyledPage {
  const cs = page.containers
  // A page with a real layout of its own keeps it; so does anything that does not fit. Unchanged beats broken.
  const unchanged: StyledPage = { page }
  if (!cs.length || cs.length > LIMITS.containersPerPage || !plainStack(cs)) return unchanged

  const n = cs.length
  const first = cs[0]!
  const last = cs[n - 1]!
  const hasList = cs.some(c => c.type === 'list')

  // Title: a first text line that is short, or a "SHOPPING: 3 left   Menu: tap, then hold" line.
  let title = -1
  let titleLines = 1
  // A lone {number} first is content (its big digits need the body), never a title.
  // A title holding a long value ("Result: {answer}") would be cut to one line, so that is body too.
  const long = (c: Container) => c.type === 'text' && showsLongValue(c.text, kinds)
  if (n > 1 && first.type === 'text' && !first.text.includes('\n') && wholeRefKey(first.text) === undefined && !long(first)) {
    const lines = templateLines(first.text)
    if (lines === 1 && first.text.length <= TITLE_CHARS) title = 0
    else if (lines <= 2 && (hasList || HINT.test(first.text))) (title = 0), (titleLines = lines)
  }

  // Hints: the last container, when it is text about gestures and something else is left for the body.
  let hint = -1
  let hintLines = 0
  if (last.type === 'text' && n - 1 !== title && HINT.test(last.text) && n - (title === 0 ? 1 : 0) > 1) {
    hint = n - 1
    hintLines = templateLines(last.text)
  }
  if (hintLines > MAX_HINT_LINES) return unchanged

  const body = cs.map((_, i) => i).filter(i => i !== title && i !== hint)
  const bodyFirst = title < 0 ? 0 : GRID.bodyFirst
  const bodyLast = hint < 0 ? GRID.lines - 1 : GRID.lines - hintLines - 1
  const room = bodyLast - bodyFirst + 1
  const need = body.map(i => {
    const c = cs[i]!
    if (c.type === 'list') return LIST_MIN_LINES
    return long(c) ? Math.max(VALUE_MIN_LINES, templateLines(c.text)) : templateLines(c.text)
  })
  const needed = need.reduce((a, b) => a + b, 0)
  if (needed > room) return unchanged
  const gap = needed + body.length - 1 <= room ? 1 : 0
  // What is left goes to the list, else to a lone {number} (so its big digits get room), else to the
  // first block with a long value, else to the last block. A countdown's number grows only when it is
  // drawn (BIG_COUNTDOWN or TIMER_RING); as text, room under it is only a hole.
  const spare = room - needed - gap * (body.length - 1)
  let grow = body.findIndex(i => cs[i]!.type === 'list')
  if (grow < 0) grow = body.findIndex(i => {
    const c = cs[i]!
    const key = c.type === 'text' ? wholeRefKey(c.text) : undefined
    return key !== undefined && (SWITCHES.countdown || SWITCHES.timerRing || page.countdown?.key !== key)
  })
  if (grow < 0) grow = body.findIndex(i => long(cs[i]!))
  if (grow < 0) grow = body.length - 1
  need[grow]! += spare

  // Lines each container takes, then boxes on the grid.
  const span = new Map<number, { start: number; lines: number }>()
  if (title >= 0) span.set(title, { start: 0, lines: titleLines })
  let at = bodyFirst
  body.forEach((i, k) => {
    span.set(i, { start: at, lines: need[k]! })
    at += need[k]! + gap
  })
  if (hint >= 0) span.set(hint, { start: GRID.lines - hintLines, lines: hintLines })

  const boxes = cs.map((c, i) => {
    const { start, lines } = span.get(i)!
    if (c.type === 'list') {
      const y = lineY(start) + 4
      return { x: LIST_X, y, w: LIST_W, h: lineY(start + lines) - 4 - y }
    }
    return { x: GRID.left, y: lineY(start), w: GRID.right - GRID.left, h: textHeight(lines) }
  })
  // A text box is 2 px taller than its lines (descenders); never let that reach the box below.
  const tops = boxes.map(b => b.y)
  for (const b of boxes) {
    const below = Math.min(LIMITS.screenHeight, ...tops.filter(t => t > b.y))
    b.h = Math.min(b.h, below - b.y)
  }

  const tones: Record<string, Tone> = {}
  cs.forEach((c, i) => {
    if (c.type === 'text') tones[c.id] = i === title ? TONE.dim : i === hint ? TONE.faint : TONE.strong
  })
  const containers = cs.map((c, i) => ({ ...c, ...boxes[i]! }))
  return { page: { ...page, containers }, tones, padding: 0 }
}
