// The one layout every built-in (host) screen uses: a "card". A dim title on line 0, the body on
// lines 2 to 8, one dim gesture line on line 9. Made apps get the same grid through host/app-style.ts, which places
// their own containers on it.
// Screens describe what to say; only this file knows where things go, so no screen holds a y position.

import { LIMITS, type Container, type Page } from '@appmaker/shared'

/** Text brightness (the SDK's textColor, 0 to 4). 0 is never used: it may not show at all.
 * No screen may need brightness to make sense (real glasses are untested), only to rank things. */
export const TONE = {
  /** What the wearer acts on, the main content. */
  strong: 4,
  /** Context and titles. */
  dim: 2,
  /** The gesture line. */
  faint: 1,
} as const
export type Tone = (typeof TONE)[keyof typeof TONE]

/** The line grid: line n starts at y = top + pitch * n, text runs from x = left to x = right. */
export const GRID = { top: 6, pitch: 27, left: 16, right: 560, lines: 10, bodyFirst: 2, bodyLast: 8, footer: 9 } as const
export const lineY = (n: number) => GRID.top + GRID.pitch * n
/** A text box `lines` lines tall (the 2 extra pixels keep descenders, as in the probe). */
export const textHeight = (lines: number) => GRID.pitch * lines + 2

/** Host lists keep a margin to the screen edges so the card looks like the rest of the host screens.
 * (The right-border loss of #88 was the row width, now set in render.ts; the margin is not needed for it.) */
export const LIST_X = 8
export const LIST_W = 552
/** Height of one list row in the simulator (the probe's list: rows 40 px apart). */
export const LIST_ROW_H = 40

/** The gesture line's separator. */
export const SEP = '  ·  '

/** Rough width of one character of the (proportional) font, used only to place the status at the
 * right edge. Digits and capitals are about this wide; most lower-case letters are narrower. */
const CHAR_W = 10
/** The title stays on one line. */
export const TITLE_CHARS = 40
export const STATUS_CHARS = 12

export type Block =
  | {
      text: string
      tone?: Tone
      /** Lines this block takes. Default: its line breaks + 1; the last block takes what is left of the body. */
      lines?: number
      /** Empty lines before it (default 1; nothing before the first block). */
      gap?: number
      /** Absolute start line instead of following the block above (e.g. 1 for a list right under the title). */
      at?: number
      /** Container name (default b0, b1, ...). */
      id?: string
    }
  | { list: string[]; lines?: number; gap?: number; at?: number; id?: string }

export interface CardSpec {
  title: string
  /** A short status at the right of the title line ("3 apps"). */
  status?: string
  body: Block[]
  /** Gesture hints, joined into the one gesture line. */
  footer?: string[]
}

/** A page plus what the display needs to draw it as a card. Spread it into a View. */
export interface Card {
  page: Page
  tones: Record<string, Tone>
  /** The grid above is measured with no padding inside a container (the probe's geometry). */
  padding: 0
}

export function card({ title, status, body, footer }: CardSpec): Card {
  const containers: Container[] = []
  const tones: Record<string, Tone> = {}
  const add = (c: Container, tone?: Tone) => {
    containers.push(c)
    if (tone !== undefined) tones[c.id] = tone
  }

  const statusText = status?.slice(0, STATUS_CHARS)
  const statusW = statusText ? Math.max(40, statusText.length * CHAR_W) : 0
  const statusX = GRID.right - statusW
  const titleW = statusText ? statusX - 8 - GRID.left : GRID.right - GRID.left
  add({ id: 'title', type: 'text', text: clipLine(title, TITLE_CHARS), x: GRID.left, y: lineY(0), w: titleW, h: textHeight(1) }, TONE.dim)
  if (statusText) add({ id: 'status', type: 'text', text: statusText, x: statusX, y: lineY(0), w: statusW, h: textHeight(1) }, TONE.dim)

  let next = GRID.bodyFirst
  body.forEach((b, i) => {
    const last = i === body.length - 1
    const start = b.at ?? next + (i === 0 ? 0 : (b.gap ?? 1))
    const lines = b.lines ?? (last ? GRID.bodyLast + 1 - start : 'text' in b ? b.text.split('\n').length : 1)
    const end = start + lines - 1
    if (start < 1 || end > GRID.bodyLast) throw new Error(`card "${title}": block ${i} runs over the body (lines ${start} to ${end})`)
    next = end + 1
    const id = b.id ?? `b${i}`
    if ('list' in b) {
      // The list's own row boxes are taller than a text line: it starts a little below its line
      // and stops short of the gesture line, so its selection border never touches it.
      // A list shorter than its box is drawn centred in it (seen in the simulator), so the box
      // is only as tall as its rows and the list stays under the title.
      const y = lineY(start) + 4
      const h = Math.min(lineY(end + 1) - 4 - y, Math.max(1, b.list.length) * LIST_ROW_H)
      add({ id, type: 'list', items: b.list, input: true, x: LIST_X, y, w: LIST_W, h })
    } else add({ id, type: 'text', text: b.text, x: GRID.left, y: lineY(start), w: GRID.right - GRID.left, h: textHeight(lines) }, b.tone ?? TONE.strong)
  })

  if (footer?.length)
    add({ id: 'footer', type: 'text', text: footer.join(SEP), x: GRID.left, y: lineY(GRID.footer), w: GRID.right - GRID.left, h: textHeight(1) }, TONE.faint)

  // Exactly one container takes input. A list must (its taps carry the row). Otherwise the title:
  // it is one fixed line, so it never scrolls and a swipe always arrives as a swipe.
  const lists = containers.filter(c => c.type === 'list')
  if (lists.length > 1) throw new Error(`card "${title}": at most one list`)
  if (!lists.length) containers[0] = { ...containers[0]!, input: true }
  if (containers.length > LIMITS.containersPerPage) throw new Error(`card "${title}": ${containers.length} containers, max ${LIMITS.containersPerPage}`)
  return { page: { containers }, tones, padding: 0 }
}

/** Cuts a one-line string to `max` characters, ending in "..." when cut. */
export const clipLine = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)

/** Remembers the last card built from the same inputs, so a screen hands the display the same
 * Page object while nothing changed. The display only updates text in place on the same Page;
 * a new object on every view() would rebuild the whole page each time. */
export function cached<K extends unknown[]>(build: (...key: K) => Card): (...key: K) => Card {
  let last: { key: string; card: Card } | undefined
  return (...key) => {
    const k = JSON.stringify(key)
    if (last?.key !== k) last = { key: k, card: build(...key) }
    return last.card
  }
}
