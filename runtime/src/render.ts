// Turns one page of a spec (plus current state) into SDK page containers.

import {
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  TextContainerProperty,
} from '@evenrealities/even_hub_sdk'
import { fill, LIMITS, type Page, type StateValue } from '@appmaker/shared'

export interface RenderedPage {
  containerTotalNum: number
  textObject: TextContainerProperty[]
  listObject: ListContainerProperty[]
  menuObject?: MenuContainerProperty
}

export function renderPage(page: Page, state: Record<string, StateValue>): RenderedPage {
  const n = page.containers.length
  const inputIndex = Math.max(0, page.containers.findIndex(c => c.input))
  const slot = Math.floor(LIMITS.screenHeight / n)
  const textObject: TextContainerProperty[] = []
  const listObject: ListContainerProperty[] = []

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
    if (c.type === 'text') {
      // An empty string can render as nothing at all, so keep a space.
      const content = fill(c.text, state).slice(0, LIMITS.textChars) || ' '
      textObject.push(new TextContainerProperty({ ...common, content }))
    } else {
      const items = c.items.map(it => fill(it, state).slice(0, LIMITS.listItemChars))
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
    }
  })

  const menuObject = page.menu?.length
    ? new MenuContainerProperty({
        menuItems: page.menu.map((m, i) => new MenuItemProperty({ itemName: m.label, itemID: i + 1 })),
      })
    : undefined

  return { containerTotalNum: n, textObject, listObject, menuObject }
}
