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

function listState(c: ListContainer, state: Record<string, StateValue>): string[] {
  const v = c.itemsFrom === undefined ? undefined : state[c.itemsFrom]
  return Array.isArray(v) ? v : []
}

/** True while a list bound to state is empty and shows its one placeholder line.
 * Selecting that line must do nothing, so the host asks before running onSelect. */
export function isPlaceholder(c: ListContainer, state: Record<string, StateValue>): boolean {
  return c.itemsFrom !== undefined && listState(c, state).length === 0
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

export function renderPage(page: Page, state: Record<string, StateValue>, hostMenu: string[] = []): RenderedPage {
  const n = page.containers.length
  const inputIndex = Math.max(0, page.containers.findIndex(c => c.input))
  const slot = Math.floor(LIMITS.screenHeight / n)
  const textObject: TextContainerProperty[] = []
  const listObject: ListContainerProperty[] = []

  // Text and fixed lists first, so a list bound to state can be given what is left of the
  // page's character budget (a device limit: a rebuild over pageChars is rejected).
  const contents = page.containers.map((c): { items?: string[]; bound?: string[] } => {
    if (c.type === 'text') {
      // An empty string can render as nothing at all, so keep a space.
      return { items: [fill(c.text, state).slice(0, LIMITS.textChars) || ' '] }
    }
    if (c.itemsFrom === undefined) return { items: (c.items ?? []).map(it => fill(it, state).slice(0, LIMITS.listItemChars)) }
    const stored = listState(c, state)
    // The placeholder counts as fixed text: it is shown instead of the items, never next to them.
    if (!stored.length) return { items: [(c.empty ?? DEFAULT_EMPTY).slice(0, Math.min(LIMITS.emptyChars, LIMITS.listItemChars))] }
    return { bound: stored }
  })
  const fixedChars = contents.reduce((sum, c) => sum + (c.items ?? []).reduce((t, it) => t + it.length, 0), 0)
  const boundItems = contents.reduce((sum, c) => sum + (c.bound?.length ?? 0), 0)
  // Equal share per bound item, whatever the items are, so the total always fits.
  const share = boundItems ? Math.max(1, Math.min(LIMITS.listItemChars, Math.floor((LIMITS.pageChars - fixedChars) / boundItems))) : 0

  page.containers.forEach((c, i) => {
    // Containers without a layout are stacked top to bottom in equal slots.
    const box = c.w !== undefined ? { x: c.x!, y: c.y!, w: c.w, h: c.h! } : { x: 0, y: i * slot, w: LIMITS.screenWidth, h: slot }
    const common = {
      xPosition: box.x,
      yPosition: box.y,
      width: box.w,
      height: box.h,
      borderWidth: 0,
      borderColor: 5,
      paddingLength: 4,
      containerID: i + 1,
      containerName: c.id,
      isEventCapture: i === inputIndex ? 1 : 0,
    }
    const content = contents[i]!
    if (c.type === 'text') {
      textObject.push(new TextContainerProperty({ ...common, content: content.items![0]! }))
      return
    }
    const items = content.items ?? content.bound!.map(it => shown(it, c.ticks).slice(0, share))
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

/** The text containers whose content changed, when that is ALL that changed between two
 * renders of the same page (same layout, lists and menu). Null means a full rebuild is needed.
 * A text-only update does not rebuild the page, so the selection and the BLE traffic stay small. */
export function textOnlyChanges(prev: RenderedPage, next: RenderedPage): TextContainerProperty[] | null {
  if (prev.textObject.length !== next.textObject.length) return null
  const shape = (r: RenderedPage) =>
    JSON.stringify({
      total: r.containerTotalNum,
      lists: r.listObject,
      menu: r.menuObject,
      texts: r.textObject.map(t => ({ ...t, content: undefined })),
    })
  if (shape(prev) !== shape(next)) return null
  return next.textObject.filter((t, i) => t.content !== prev.textObject[i]!.content)
}
