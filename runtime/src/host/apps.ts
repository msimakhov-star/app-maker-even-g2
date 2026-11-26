// The saved apps in memory, and the writes that keep them in storage. Built on the pure
// functions in store.ts; this class only owns the list and the one chain of writes.

import type { AppSpec, StateValue } from '@appmaker/shared'
import { renameApp } from '../rename.ts'
import { addApp, byRecent, loadApps, removeApp, replaceSpec, saveApps, touch, uniqueName, type KeyValue, type SavedApp } from '../store.ts'

type State = Record<string, StateValue>
type Report = (text: string, error?: boolean) => void

export class AppsStore {
  private apps: SavedApp[]
  private writing: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly kv: KeyValue,
    initial: SavedApp[],
    private readonly report: Report,
    private readonly now: () => number = Date.now,
  ) {
    this.apps = initial
  }

  static async load(kv: KeyValue, report: Report, now?: () => number): Promise<AppsStore> {
    return new AppsStore(kv, await loadApps(kv), report, now)
  }

  /** In storage order. */
  list(): SavedApp[] {
    return this.apps
  }

  /** Most recently opened first (what the My apps list shows). */
  recent(): SavedApp[] {
    return byRecent(this.apps)
  }

  find(id: string): SavedApp | undefined {
    return this.apps.find(a => a.id === id)
  }

  /** Adds an app to the saved list. A dropped app (the list was full) is told on the phone only. */
  keep(spec: AppSpec, state?: State): SavedApp {
    const added = addApp(this.apps, spec, this.now())
    this.apps = state ? touch(added.apps, added.app.id, state, this.now()) : added.apps
    this.persist()
    if (added.dropped) this.report(`Saved apps are full: removed "${added.dropped.spec.name}", the one opened longest ago.`, true)
    return this.find(added.app.id)!
  }

  /** Keeps a state change of a saved app. Callers write after an action sequence, after a
   * countdown's `then` and when the wearer leaves the app, never on every tick. */
  saveState(id: string, state: State): void {
    this.apps = touch(this.apps, id, state, this.now())
    this.persist()
  }

  /** Marks the app as just opened and returns it. */
  open(id: string): SavedApp | undefined {
    const app = this.find(id)
    if (!app) return undefined
    this.saveState(id, app.state)
    return app
  }

  /** Renames an app (trimmed, cut to the name limit, unique among the others). Null when the name is empty or the app is gone. */
  rename(id: string, name: string): SavedApp | null {
    const next = renameApp(this.apps, id, name)
    if (!next) return null
    this.apps = next
    this.persist()
    return this.find(id) ?? null
  }

  remove(id: string): void {
    this.apps = removeApp(this.apps, id)
    this.persist()
  }

  /** Swaps a changed spec into a saved app. State survives where its key and kind still match and
   * the wearer changed it (see migrateState).
   * Returns the new app; its state object is not the stored one (the store keeps a copy). */
  replace(existing: SavedApp, spec: AppSpec, currentState: State): SavedApp {
    const named = { ...spec, name: uniqueName(spec.name, this.apps.filter(a => a.id !== existing.id).map(a => a.spec.name)) }
    const replaced = replaceSpec(existing, named, currentState)
    this.apps = touch(
      this.apps.map(a => (a.id === replaced.id ? replaced : a)),
      replaced.id,
      replaced.state,
      this.now(),
    )
    this.persist()
    return replaced
  }

  /** Resolves when every write so far is done. */
  flush(): Promise<unknown> {
    return this.writing
  }

  // Every change goes out through one promise chain so two writes never overlap.
  private persist(): void {
    const snapshot = this.apps
    this.writing = this.writing.then(() => saveApps(this.kv, snapshot)).catch(e => this.report(`Saving apps failed: ${(e as Error).message}`, true))
  }
}
