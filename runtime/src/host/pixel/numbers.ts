// Big numbers: a made app's text container that shows only one number ("{count}", "{left:mmss}")
// is drawn as big pixel digits in an image tile, with no change to the app spec. The text
// container stays (same id, still takes the input) with content ' ', and the tile sits over it:
// the simulator showed the digits on top and swipes still reaching the text container.

import { ImageContainerProperty, TextContainerProperty } from '@evenrealities/even_hub_sdk'
import { LIMITS, type Page, type StateValue } from '@appmaker/shared'
import { TILE_H, TILE_W, TONE, blank, toBytes } from './canvas.ts'
import { drawTextCentred, textHeight, textWidth } from './font.ts'

/** The two switches. BIG_NUMBERS off draws every page exactly as before. */
export const BIG_NUMBERS = true
/** A countdown's number changes every second, and an image write per second is too costly on
 * Bluetooth (one tile is ~170-200 ms on glass), so a countdown stays text unless this is on. */
export const BIG_COUNTDOWN = false

export interface BigSwitches {
  numbers: boolean
  countdown: boolean
}
export const SWITCHES: BigSwitches = { numbers: BIG_NUMBERS, countdown: BIG_COUNTDOWN }

/** Below this the digits are no bigger than the system font's, so a tile is not worth its cost. */
export const MIN_SCALE = 3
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
  scale: number
}

const WHOLE_REF = /^\s*\{([a-zA-Z_][a-zA-Z0-9_]*)(:mmss)?\}\s*$/
const NUMBER = /^-?\d+(:\d+)?$/

/** The state key when the whole text is one plain or :mmss reference, else undefined. */
export function wholeRefKey(text: string): string | undefined {
  return WHOLE_REF.exec(text)?.[1]
}

/** Largest integer scale at which `text` fits in w x h, or 0 when none does. */
export function fitScale(text: string, w: number, h: number): number {
  let s = Math.floor(h / textHeight(1))
  while (s > 0 && textWidth(text, s) > w) s--
  return s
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
 * m:ss, and the digits fit its box at MIN_SCALE or more; at most MAX_IMAGES per page.
 */
export function bigNumbers(
  page: Page,
  state: Record<string, StateValue>,
  rendered: Rendered,
  switches: BigSwitches = SWITCHES,
): { textObject: TextContainerProperty[]; imageObject: ImageContainerProperty[]; bigNumbers: BigNumber[]; containerTotalNum: number } | null {
  if (!switches.numbers) return null
  const ids = new Set(page.containers.map(c => c.id))
  const found: BigNumber[] = []
  let nextId = rendered.containerTotalNum
  const textObject = rendered.textObject.map(t => {
    if (found.length >= MAX_IMAGES) return t
    const c = page.containers.find(c => c.id === t.containerName)
    if (!c || c.type !== 'text') return t
    const key = wholeRefKey(c.text)
    if (key === undefined || !(key in state)) return t
    if (!switches.countdown && page.countdown?.key === key) return t
    const text = (t.content ?? '').trim()
    if (!NUMBER.test(text)) return t
    const tile = tileFor(t)
    if (tile.w < MIN_SIDE || tile.h < MIN_SIDE) return t
    const scale = fitScale(text, tile.w, tile.h)
    if (scale < MIN_SCALE) return t
    const containerID = nextId + 1
    const containerName = `big${containerID}`
    // A spec id could be "big9"; names must be unique on a page, so that container stays text.
    if (ids.has(containerName) || containerName.length > LIMITS.containerIdChars) return t
    nextId = containerID
    found.push({ containerID, containerName, ...tile, text, scale })
    // An empty string can render as nothing at all, so keep a space (as render.ts does).
    return new TextContainerProperty({ ...t, content: ' ' })
  })
  if (!found.length) return null
  const imageObject = found.map(
    b => new ImageContainerProperty({ xPosition: b.x, yPosition: b.y, width: b.w, height: b.h, containerID: b.containerID, containerName: b.containerName }),
  )
  return { textObject, imageObject, bigNumbers: found, containerTotalNum: nextId }
}

/** The raw grey bytes for one tile: bright digits centred, 0 (see-through) elsewhere. */
export function numberBytes(b: BigNumber): number[] {
  const g = blank(b.w, b.h)
  drawTextCentred(g, 0, 0, b.w, b.h, b.text, TONE.bright, b.scale)
  return toBytes(g)
}
