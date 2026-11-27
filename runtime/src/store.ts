// Saved apps: pure functions over a list of apps, plus load/save through an injected key-value
// store. No SDK and no DOM here, so all of it is tested with a fake store.

import { LIMITS, TICKED, validateSpec, type AppSpec, type StateValue } from '@appmaker/shared'

export interface SavedApp {
  id: string
  spec: AppSpec
  state: Record<string, StateValue>
  savedAt: number
  openedAt: number
}

export interface KeyValue {
  get(key: string): Promise<string>
  set(key: string, value: string): Promise<unknown>
}

/** The v2 in the key is the spec version: a later spec version must not read these as its own. */
export const STORE_KEY = 'appmaker.apps.v2'
/** The My apps list has LIMITS.listItems rows and one of them is "Example apps". */
export const MAX_SAVED = 19

const kindOf = (v: StateValue): 'list' | 'string' | 'number' | 'boolean' => (Array.isArray(v) ? 'list' : (typeof v as 'string'))
const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Carries old state over to a (possibly changed) spec. A value survives only when the new spec
 * still has the key with the same kind; everything else gets the new default. Lists are clipped,
 * so state read from storage can never break a display limit.
 * `oldStart` is the old spec's starting state, given when the spec was changed: a value still at
 * its old start was never touched by the wearer, so it takes the new start. Otherwise "make the
 * goal 10" would be undone by the old goal of 8 and the change would look ignored. */
export function migrateState(
  old: Record<string, StateValue>,
  spec: AppSpec,
  oldStart?: Record<string, StateValue>,
): Record<string, StateValue> {
  const next = structuredClone(spec.state)
  for (const [key, fallback] of Object.entries(next)) {
    const value = (old as Record<string, unknown> | undefined)?.[key]
    if (value === undefined) continue
    if (oldStart && Object.hasOwn(oldStart, key) && sameValue(value, oldStart[key])) continue
    if (kindOf(fallback) === 'list') {
      if (isStringList(value))
        next[key] = value.slice(0, LIMITS.listItems).map(it => it.slice(0, LIMITS.listStateItemChars + TICKED.length))
    } else if (typeof value === typeof fallback) {
      next[key] = value as StateValue
    }
  }
  return next
}

/** Never throws: storage that is empty, damaged or from an older spec version just yields fewer apps. */
export async function loadApps(kv: KeyValue): Promise<SavedApp[]> {
  let raw: unknown
  try {
    raw = JSON.parse(await kv.get(STORE_KEY))
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const apps: SavedApp[] = []
  for (const item of raw as Array<Partial<SavedApp> | null>) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue
    // Re-validate: the stored spec was valid once, but the validator may have changed since.
    const checked = validateSpec(item.spec)
    if (!checked.ok) continue
    const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0)
    apps.push({
      id: item.id,
      spec: checked.spec,
      state: migrateState(item.state ?? {}, checked.spec),
      savedAt: num(item.savedAt),
      openedAt: num(item.openedAt),
    })
  }
  return apps.slice(0, MAX_SAVED)
}

export async function saveApps(kv: KeyValue, apps: SavedApp[]): Promise<void> {
  await kv.set(STORE_KEY, JSON.stringify(apps))
}

/** The name, or the name with " 2", " 3", ... so that two apps never look the same in the list. */
export function uniqueName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`
    // The base is shortened first: the suffix is what tells the apps apart.
    const candidate = name.slice(0, LIMITS.appNameChars - suffix.length).trimEnd() + suffix
    if (!taken.includes(candidate)) return candidate
  }
}

/** A random id. Not crypto.randomUUID: browsers offer it only on https or localhost, and the
 * glasses load the page over plain http from the laptop's network address, where it is missing
 * and every "make an app" failed. getRandomValues works on any page. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
}

export function addApp(
  apps: SavedApp[],
  spec: AppSpec,
  now: number,
): { apps: SavedApp[]; app: SavedApp; dropped?: SavedApp } {
  const app: SavedApp = {
    id: newId(),
    spec: { ...spec, name: uniqueName(spec.name, apps.map(a => a.spec.name)) },
    state: structuredClone(spec.state),
    savedAt: now,
    openedAt: now,
  }
  const all = [...apps, app]
  if (all.length <= MAX_SAVED) return { apps: all, app }
  // The new app has the newest openedAt, so it is never the one dropped (the first of equals is).
  const dropped = all.reduce((a, b) => (b.openedAt < a.openedAt ? b : a))
  return { apps: all.filter(a => a !== dropped), app, dropped }
}

/** The caller passes a spec whose name is already unique among the other apps. */
export function replaceSpec(app: SavedApp, spec: AppSpec, currentState: Record<string, StateValue>): SavedApp {
  return { ...app, spec, state: migrateState(currentState, spec, app.spec.state) }
}

export function touch(apps: SavedApp[], id: string, state: Record<string, StateValue>, now: number): SavedApp[] {
  return apps.map(a => (a.id === id ? { ...a, state: structuredClone(state), openedAt: now } : a))
}

export const removeApp = (apps: SavedApp[], id: string): SavedApp[] => apps.filter(a => a.id !== id)

export const byRecent = (apps: SavedApp[]): SavedApp[] => [...apps].sort((a, b) => b.openedAt - a.openedAt)
