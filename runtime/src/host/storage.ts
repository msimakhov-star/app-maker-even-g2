// Key-value storage kept in two places: the page's own localStorage and the phone bridge's.
// The simulator does not keep bridge storage across restarts (checked 25 Nov), so the page copy
// is what survives there; on glasses the bridge copy covers a cleared WebView.

import type { KeyValue } from '../device.ts'

/** The part of the SDK bridge this module uses. */
export interface BridgeStorage {
  getLocalStorage(key: string): Promise<string>
  setLocalStorage(key: string, value: string): Promise<boolean>
}

export type PageStorage = Pick<Storage, 'getItem' | 'setItem'>

/** The page's localStorage, or null where reading the property throws (blocked site data). */
export function pageStorage(): PageStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * The page copy is written first and synchronously, before the first await: a save made while the
 * app is closing may never see the bridge answer. Reads prefer the page copy because it is always
 * the newer one: a refused bridge write leaves an older value there. A failed bridge write goes to
 * `onError`; the returned promise says whether either copy was stored.
 */
export function createStorage(bridge: BridgeStorage, page: PageStorage | null, onError: (message: string) => void = () => {}): KeyValue {
  return {
    async set(key, value) {
      let stored = false
      try {
        page?.setItem(key, value)
        stored = page != null
      } catch {
        // Private mode or a blocked store: the bridge copy is still tried below.
      }
      try {
        if (await bridge.setLocalStorage(key, value)) return true
        onError('Bridge storage refused the write')
      } catch (e) {
        onError(`Bridge storage failed: ${(e as Error).message}`)
      }
      return stored
    },
    async get(key) {
      try {
        const v = page?.getItem(key)
        if (v) return v
      } catch {
        // Fall through to the bridge copy.
      }
      return bridge.getLocalStorage(key).catch(() => '')
    },
  }
}
