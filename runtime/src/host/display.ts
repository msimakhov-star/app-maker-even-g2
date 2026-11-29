// Drawing to the glasses: turns a view into bridge calls, one at a time. It imports no page
// code (the phone page, the DOM), so a test can drive it with a fake bridge.

import {
  CreateStartUpPageContainer,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type StartUpPageCreateResult,
} from '@evenrealities/even_hub_sdk'
import type { Page, StateValue } from '@appmaker/shared'
import { renderPage, textOnlyChanges, type RenderedPage } from '../render.ts'
import { bigNumbers, numberBytes } from './pixel/numbers.ts'

export interface View {
  page: Page
  state?: Record<string, StateValue>
  hostMenu?: string[]
  /** Text brightness 0 to 4 by container id: host screens (host/card.ts) and styled made apps (host/app-style.ts). */
  tones?: Record<string, number>
  /** Padding inside every container (default 4, what an unstyled made app gets). */
  padding?: number
  /** A made app drawn in the card style (host/app-style.ts): it gives tones, which renderPage takes
   * for a host screen and so draws no big numbers; this puts them back. */
  app?: boolean
}

/** The bridge calls drawing needs, so a test can fake them. */
export interface DrawBridge {
  createStartUpPageContainer(container: CreateStartUpPageContainer): Promise<StartUpPageCreateResult>
  rebuildPageContainer(container: RebuildPageContainer): Promise<boolean>
  textContainerUpgrade(container: TextContainerUpgrade): Promise<boolean>
  updateImageRawData(data: ImageRawDataUpdate): Promise<ImageRawDataUpdateResult>
}

/** `report` is told about draw problems (it is an error line, shown on the phone). */
export interface Display {
  show(view: View): Promise<unknown>
  /** One in-place text write for an animation frame: container `id` of `page` gets `text`.
   * It joins the same queue as show(), and is dropped (resolves false) when, by the time it runs,
   * the glasses no longer show `page`: a stale frame never draws over a newer screen.
   * Never a rebuild: a rebuild would reset a list's selection. */
  update(page: Page, id: string, text: string): Promise<boolean>
}

export function createDisplay(bridge: DrawBridge, report: (text: string) => void): Display {
  let created = false
  let drawing: Promise<unknown> = Promise.resolve()
  /** The last thing sent to the glasses, to tell a text-only change from a real one. */
  let last: { page: Page; rendered: RenderedPage } | null = null
  /** What each big-number tile on the glasses shows now (container ID to text). Emptied by every
   * create or rebuild, so the tiles of a new page are all written after it draws. */
  let tiles = new Map<number, string>()
  /** Counts show() calls, so a draw can tell a newer one is queued behind it. */
  let queued = 0

  /** Writes the big-number tiles that differ from what the glasses show, one at a time. Stops as
   * soon as a newer show() is queued: that one writes the newest number (or draws another page,
   * whose container IDs repeat), so fast taps cost one write, not one per tap. */
  async function writeTiles(r: RenderedPage, mine: number): Promise<void> {
    for (const b of r.bigNumbers ?? []) {
      if (mine !== queued) return
      if (tiles.get(b.containerID) === b.text) continue
      const result = await bridge.updateImageRawData(
        new ImageRawDataUpdate({ containerID: b.containerID, containerName: b.containerName, imageData: numberBytes(b) }),
      )
      if (!ImageRawDataUpdateResult.isSuccess(ImageRawDataUpdateResult.normalize(result))) {
        // The next draw rebuilds the page and sends every tile again.
        last = null
        tiles = new Map()
        return report(`updateImageRawData failed: ${String(result)}`)
      }
      tiles.set(b.containerID, b.text)
    }
  }

  /** Serialises writes to the glasses: the BLE queue cannot take overlapping rebuilds. */
  function show({ page, state = {}, hostMenu = [], tones, padding, app }: View) {
    let r: RenderedPage = renderPage(page, state, hostMenu, { tones, padding })
    if (app && tones) {
      const big = bigNumbers(page, state, r)
      if (big) r = { ...r, ...big }
    }
    const payload = {
      containerTotalNum: r.containerTotalNum,
      textObject: r.textObject.length ? r.textObject : undefined,
      listObject: r.listObject.length ? r.listObject : undefined,
      menuObject: r.menuObject,
      ...(r.imageObject ? { imageObject: r.imageObject } : {}),
    }
    const mine = ++queued
    const work = async () => {
      // Same page and only text changed (a countdown tick): update the text in place.
      // A rebuild would redraw everything and reset a list's selection. Decided here, when
      // the draw runs, so it is judged against what really reached the glasses before it.
      const changes = last && last.page === page && created ? textOnlyChanges(last.rendered, r) : null
      if (changes) {
        let ok = true
        for (const t of changes)
          ok &&= await bridge.textContainerUpgrade(
            new TextContainerUpgrade({
              // No contentOffset / contentLength: the official minimal template replaces the
              // whole text this way, and a partial replace could leave old characters behind
              // when the new text is shorter (10:00 to 9:59).
              containerID: t.containerID,
              containerName: t.containerName,
              content: t.content,
              ...(t.textColor === undefined ? {} : { textColor: t.textColor }),
            }),
          )
        if (ok) {
          last = { page, rendered: r }
          return writeTiles(r, mine)
        }
        // The glasses refused the update: fall back to a full rebuild.
      }
      tiles = new Map()
      if (!created) {
        const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(payload))
        created = result === 0
        // The host refuses a second startup page. That is what happens when only the WebView
        // reloads (seen in the simulator: result 1 on every draw, and the glasses kept the old
        // screen for good). The page from before the reload still exists, so rebuild it.
        if (!created && (await bridge.rebuildPageContainer(new RebuildPageContainer(payload)))) created = true
        if (!created) {
          last = null
          return report(`createStartUpPageContainer failed: ${result}, and the rebuild after it failed too`)
        }
      } else if (!(await bridge.rebuildPageContainer(new RebuildPageContainer(payload)))) {
        last = null
        return report('rebuildPageContainer failed: the glasses refused the page')
      }
      last = { page, rendered: r }
      await writeTiles(r, mine)
    }
    // A failed draw must not break the chain, or every later draw would be skipped. `last` is
    // cleared so the next draw is a full rebuild instead of a text update on a page that is not there.
    drawing = drawing.then(work).catch(e => {
      last = null
      report(`Drawing failed: ${(e as Error).message}`)
    })
    return drawing
  }

  function update(page: Page, id: string, text: string): Promise<boolean> {
    const work = async (): Promise<boolean> => {
      if (!created || !last || last.page !== page) return false
      const i = last.rendered.textObject.findIndex(t => t.containerName === id)
      const t = last.rendered.textObject[i]
      if (!t) return false
      if (t.content === text) return true
      const ok = await bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: t.containerID,
          containerName: t.containerName,
          content: text,
          ...(t.textColor === undefined ? {} : { textColor: t.textColor }),
        }),
      )
      // Remember what the glasses now show, so the next show() of this page compares against it
      // (a redraw puts the page's own text back with an in-place update).
      if (ok && last?.page === page) {
        const textObject = [...last.rendered.textObject]
        textObject[i] = new TextContainerProperty({ ...t, content: text })
        last = { page, rendered: { ...last.rendered, textObject } }
      }
      return ok
    }
    const result = drawing.then(work)
    drawing = result.catch(e => {
      last = null
      report(`Drawing failed: ${(e as Error).message}`)
    })
    return result.catch(() => false)
  }

  return { show, update }
}
