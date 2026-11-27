// Turns one page of a spec (plus current state) into SDK page containers.

import {
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  TextContainerProperty,
} from '@evenrealities/even_hub_sdk'
import { fill, isTicked, LIMITS, UNTICKED, type ListContainer, type Page, type StateValue } from '@appmaker/shared'

export interface RenderedPage {
  containerTotalNum: number
  textObject: TextContainerProperty[]
  listObject: ListContainerProperty[]
  menuObject?: MenuContainerProperty
}

const DEFAULT_EMPTY = '(empty)'

/** The right edge a list may reach. The glasses draw a list's selection border inside its box, and
 * a box that ends at x 576 loses its right edge (seen in the simulator), so lists stop a few pixels short. */
export const LIST_RIGHT_EDGE = LIMITS.screenWidth - 4
/** The width of a list that starts at x 0 and fills the screen. */
export const LIST_WIDTH = LIST_RIGHT_EDGE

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
}

export function renderPage(
  page: Page,
  state: Record<string, StateValue>,
  hostMenu: string[] = [],
  { tones, padding = 4 }: DrawOptions = {},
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
    // A list is narrowed (never moved) so its right border stays on the screen.
    const box = c.type === 'list' ? { ...placed, w: Math.max(1, Math.min(placed.w, LIST_RIGHT_EDGE - placed.x)) } : placed
    const common = {
      xPosition: box.x,
      yPosition: box.y,
      width: box.w,
      height: box.h,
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
          itemWidth: box.w,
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

  return { containerTotalNum: n, textObject, listObject, menuObject }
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
    })
  if (shape(prev) !== shape(next)) return null
  if (next.textObject.some((t, i) => t.textColor === undefined && prev.textObject[i]!.textColor !== undefined)) return null
  return next.textObject.filter((t, i) => t.content !== prev.textObject[i]!.content || t.textColor !== prev.textObject[i]!.textColor)
}
