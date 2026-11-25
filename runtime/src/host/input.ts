// Turns the SDK's raw events into the few inputs the host cares about. Pure apart from the SDK
// enum import, so it is tested with plain objects.

import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

export type Input =
  | { kind: 'tap'; list?: { container: string; index: number; name?: string } }
  | { kind: 'double' }
  | { kind: 'swipe_up' }
  | { kind: 'swipe_down' }
  | { kind: 'long_press' }
  | { kind: 'long_release' }
  | { kind: 'menu'; id: number }
  | { kind: 'audio'; pcm: Uint8Array }
  | { kind: 'exit' }

// CLICK_EVENT is 0 and protobuf drops zero values, so a tap arrives as an
// envelope with no eventType. Resolve the default inside the envelope check.
const typeOf = (env?: { eventType?: OsEventTypeList }) => (env ? (env.eventType ?? OsEventTypeList.CLICK_EVENT) : null)

/** Seen in the simulator: releasing a long press on a list also fires a click on the selected
 * row, 10 ms later. Without the guard, opening the menu on a checklist would tick an item. */
const LONG_PRESS_GUARD_MS = 400

export class InputReader {
  private longPressEndedAt = -Infinity

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** The input an event stands for, or null when the host ignores it. */
  read(event: EvenHubEvent): Input | null {
    if (event.audioEvent) {
      const pcm: unknown = event.audioEvent.audioPcm
      // Depending on the host the bytes can arrive as a plain array, so normalise them.
      return { kind: 'audio', pcm: pcm instanceof Uint8Array ? pcm : new Uint8Array(pcm as ArrayLike<number>) }
    }

    const menuId = event.menuItemClickEvent?.itemID
    if (menuId !== undefined) return { kind: 'menu', id: menuId }

    const type = typeOf(event.listEvent) ?? typeOf(event.textEvent) ?? typeOf(event.sysEvent)
    if (type === null) return null

    if (type === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) this.longPressEndedAt = this.now()
    if (event.listEvent && type === OsEventTypeList.CLICK_EVENT && this.now() - this.longPressEndedAt < LONG_PRESS_GUARD_MS) return null

    switch (type) {
      case OsEventTypeList.SYSTEM_EXIT_EVENT:
      case OsEventTypeList.ABNORMAL_EXIT_EVENT:
        return { kind: 'exit' }
      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        return { kind: 'double' }
      case OsEventTypeList.LONG_PRESS_EVENT:
        return { kind: 'long_press' }
      case OsEventTypeList.LONG_PRESS_RELEASE_EVENT:
        return { kind: 'long_release' }
      // UNVERIFIED on hardware: which scroll event a swipe up produces. Checked only in the simulator.
      case OsEventTypeList.SCROLL_TOP_EVENT:
        return { kind: 'swipe_up' }
      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        return { kind: 'swipe_down' }
      case OsEventTypeList.CLICK_EVENT: {
        const l = event.listEvent
        return l ? { kind: 'tap', list: { container: l.containerName ?? '', index: l.currentSelectItemIndex ?? 0, name: l.currentSelectItemName } } : { kind: 'tap' }
      }
      default:
        return null
    }
  }
}
