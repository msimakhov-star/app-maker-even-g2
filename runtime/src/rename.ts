// Renaming a saved app: pure, so the rules are tested without a page.

import { LIMITS } from '@appmaker/shared'
import { uniqueName, type SavedApp } from './store.ts'

/** The apps with one renamed, or null when the new name is empty. The name is trimmed, cut to the
 * app name limit and made unique among the other apps, like every name in the My apps list. */
export function renameApp(apps: SavedApp[], id: string, name: string): SavedApp[] | null {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, LIMITS.appNameChars).trimEnd()
  if (!clean || !apps.some(a => a.id === id)) return null
  const unique = uniqueName(clean, apps.filter(a => a.id !== id).map(a => a.spec.name))
  return apps.map(a => (a.id === id ? { ...a, spec: { ...a.spec, name: unique } } : a))
}
