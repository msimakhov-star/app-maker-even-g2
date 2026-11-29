// Turns one page of a spec (plus current state) into SDK page containers.

import {
  ImageContainerProperty,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  TextContainerProperty,
} from '@evenrealities/even_hub_sdk'
import { fill, isTicked, LIMITS, UNTICKED, type ListContainer, type Page, type StateValue } from '@appmaker/shared'
import { bigNumbers, SWITCHES, type BigNumber, type BigSwitches, type SpecFacts } from './host/pixel/numbers.ts'

export interface RenderedPage {
  containerTotalNum: number
  textObject: TextContainerProperty[]
  listObject: ListContainerProperty[]
  menuObject?: MenuContainerProperty
  /** Only when a big number is drawn (host/pixel/numbers.ts); absent otherwise, so a page without
   * one renders exactly as before. */
  imageObject?: ImageContainerProperty[]
  bigNumbers?: BigNumber[]
}

const DEFAULT_EMPTY = '(empty)'

function listState(c: ListContainer, state: Record<string, StateValue>): string[] {
  const v = c.itemsFrom === undefined ? undefined : state[c.itemsFrom]
  return Array.isArray(v) ? v : []
}

/** True while a list bound to state is empty and shows its one placeholder line.
 * Selecting that line must do nothing, so the host asks before running onSelect. */
export function isPlaceholder(c: ListContainer, state: Record<string, StateValue>): boolean {
  return c.itemsFrom !== undefined && listState(c, state).length === 0
}

/** Fits strings into a total character budget. The device rejects a page create or rebuild over
 * pageChars, and then the old screen stays up, so the renderer must never send more.
 * Finds the largest cap such that the sum of min(length, cap) fits, and cuts only the strings
 * longer than it: short titles and hints stay whole, long strings share what is left fairly.
 * Every string keeps at least 1 character; a cut string ends in "..." when the cap allows. */
export function fitToBudget(strings: string[], budget: number): string[] {
  const total = (cap: number) => strings.reduce((n, s) => n + Math.min(s.length, cap), 0)
  if (total(Infinity) <= budget) return strings
  let cap = 1
  while (total(cap + 1) <= budget) cap++
  return strings.map(s => (s.length <= cap ? s : cap >= 4 ? s.slice(0, cap - 3) + '...' : s.slice(0, cap)))
}

/** How a state item is drawn: ticked items as stored, others get an empty tick box. */
function shown(item: string, ticks: boolean | undefined): string {
  return ticks && !isTicked(item) ? UNTICKED + item : item
}

/** The host's own menu items for a page: all of them when they fit after the app's items, else none.
 * main.ts maps menu clicks with this same function, so the menu and the click handler cannot disagree. */
export function effectiveHostMenu(page: Page, hostMenu: string[] = []): string[] {
  return (page.menu?.length ?? 0) + hostMenu.length <= LIMITS.menuItems ? hostMenu : []
}

/** Host-only drawing options (host/card.ts). They never come from a spec, so a made app draws
 * exactly as before: no textColor at all, padding 4. */
export interface DrawOptions {
  /** Text brightness 0 to 4 by container id. A container without one gets no textColor field. */
  tones?: Record<string, number>
  /** Padding inside every container (default 4). */
  padding?: number
  /** Big-number switches; tests set them, the app uses the ones in host/pixel/numbers.ts. */
  big?: BigSwitches
  /** What the made app's spec says about its keys (numbers.ts specFacts): the timer ring's length and
   * whether a "{a} - {b}" line is a score. Without it a timer guesses its length and nothing is a score. */
  facts?: SpecFacts
}

export function renderPage(
  page: Page,
  state: Record<string, StateValue>,
  hostMenu: string[] = [],
  { tones, padding = 4, big: bigSwitches = SWITCHES, facts }: DrawOptions = {},
): RenderedPage {
  const n = page.containers.length
  const inputIndex = Math.max(0, page.containers.findIndex(c => c.input))
  const slot = Math.floor(LIMITS.screenHeight / n)
  const textObject: TextContainerProperty[] = []
  const listObject: ListContainerProperty[] = []

  // Gather every string the page will send, then fit them all to the page budget together.
  const raw = page.containers.map((c): string[] => {
    if (c.type === 'text') {
      // An empty string can render as nothing at all, so keep a space.
      return [fill(c.text, state).slice(0, LIMITS.textChars) || ' ']
    }
    if (c.itemsFrom === undefined) return (c.items ?? []).map(it => fill(it, state).slice(0, LIMITS.listItemChars))
    const stored = listState(c, state)
    // The placeholder is shown instead of the items, never next to them.
    if (!stored.length) return [(c.empty ?? DEFAULT_EMPTY).slice(0, Math.min(LIMITS.emptyChars, LIMITS.listItemChars))]
    return stored.map(it => shown(it, c.ticks).slice(0, LIMITS.listItemChars))
  })
  const fitted = fitToBudget(raw.flat(), LIMITS.pageChars)
  let at = 0
  const contents = raw.map(strings => fitted.slice(at, (at += strings.length)))

  page.containers.forEach((c, i) => {
    // Containers without a layout are stacked top to bottom in equal slots.
    const placed = c.w !== undefined ? { x: c.x!, y: c.y!, w: c.w, h: c.h! } : { x: 0, y: i * slot, w: LIMITS.screenWidth, h: slot }
    const common = {
      xPosition: placed.x,
      yPosition: placed.y,
      width: placed.w,
      height: placed.h,
      borderWidth: 0,
      borderColor: 5,
      paddingLength: padding,
      containerID: i + 1,
      containerName: c.id,
      isEventCapture: i === inputIndex ? 1 : 0,
    }
    const content = contents[i]!
    if (c.type === 'text') {
      const tone = tones?.[c.id]
      textObject.push(new TextContainerProperty({ ...common, content: content[0]!, ...(tone === undefined ? {} : { textColor: tone }) }))
      return
    }
    const items = content
    listObject.push(
      new ListContainerProperty({
        ...common,
        itemContainer: new ListItemContainerProperty({
          itemCount: items.length,
          // The simulator draws the row border inside the box, starting at the padding, and
          // clips whatever passes the box edge. A row as wide as the box lost its right border (#88, #124).
          itemWidth: Math.max(1, placed.w - 2 * padding),
          isItemSelectBorderEn: 1,
          itemName: items,
        }),
      }),
    )
  })

  const labels = [...(page.menu ?? []).map(m => m.label), ...effectiveHostMenu(page, hostMenu)]
  const menuObject = labels.length
    ? new MenuContainerProperty({
        menuItems: labels.map((label, i) => new MenuItemProperty({ itemName: label, itemID: i + 1 })),
      })
    : undefined

  const base: RenderedPage = { containerTotalNum: n, textObject, listObject, menuObject }
  // Made apps only: host screens (they pass tones) keep their own layout and text frames.
  const big = tones === undefined ? bigNumbers(page, state, base, bigSwitches, facts) : null
  return big ? { ...base, ...big } : base
}

/** The text containers whose content or brightness changed, when that is ALL that changed between
 * two renders of the same page (same layout, lists and menu). Null means a full rebuild is needed.
 * A brightness that goes from set to unset also needs a rebuild: an update cannot unset it.
 * A text-only update does not rebuild the page, so the selection and the BLE traffic stay small. */
export function textOnlyChanges(prev: RenderedPage, next: RenderedPage): TextContainerProperty[] | null {
  if (prev.textObject.length !== next.textObject.length) return null
  const shape = (r: RenderedPage) =>
    JSON.stringify({
      total: r.containerTotalNum,
      lists: r.listObject,
      menu: r.menuObject,
      texts: r.textObject.map(t => ({ ...t, content: undefined, textColor: undefined })),
      // Where the big-number tiles are is the shape; the digits in them are not (display.ts writes them).
      images: r.imageObject,
    })
  if (shape(prev) !== shape(next)) return null
  if (next.textObject.some((t, i) => t.textColor === undefined && prev.textObject[i]!.textColor !== undefined)) return null
  return next.textObject.filter((t, i) => t.content !== prev.textObject[i]!.content || t.textColor !== prev.textObject[i]!.textColor)
}
