// This install's anonymous identity with our server (issue #15). Zero setup: the first
// call registers, and the id and secret stay in the glasses app's local storage.
// Pure apart from the injected storage and register, so it runs under node:test.

export interface Creds {
  id: string
  secret: string
}

export interface KeyValue {
  get(key: string): Promise<string>
  set(key: string, value: string): Promise<boolean>
}

export const STORAGE_KEY = 'appmaker.device'
/** Storage goes over the phone bridge. If it never answers, carry on without it instead of hanging every call. */
export const STORAGE_TIMEOUT_MS = 2000

const within = <T>(p: Promise<T>, fallback: T, ms = STORAGE_TIMEOUT_MS): Promise<T> =>
  Promise.race([p.catch(() => fallback), new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms))])

const PART = /^[A-Za-z0-9_-]{1,128}$/

/** Accepts only the shape the server issues: a stored value from anywhere else is ignored. */
export function parseCreds(raw: unknown): Creds | null {
  let v: unknown = raw
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw)
    } catch {
      return null
    }
  }
  const c = v as Partial<Creds> | null
  return c && typeof c.id === 'string' && typeof c.secret === 'string' && PART.test(c.id) && PART.test(c.secret)
    ? { id: c.id, secret: c.secret }
    : null
}

export const authHeader = (c: Creds) => `Device ${c.id}.${c.secret}`

export class DeviceIdentity {
  private current: Promise<Creds> | null = null
  private renewals = new Map<string, Promise<Creds>>()

  constructor(
    private storage: () => Promise<KeyValue | null>,
    private register: () => Promise<Creds>,
  ) {}

  /** The saved identity, or a new one from the server. Calls made at the same time share one registration. */
  get(): Promise<Creds> {
    this.current ??= this.load().catch(e => {
      this.current = null // a failed registration is retried on the next call
      throw e
    })
    return this.current
  }

  /** The server answered 401 for `stale` (it lost its device file, say): register again.
   * Synchronous bookkeeping, so several calls that failed together still register only once. */
  renew(stale: Creds): Promise<Creds> {
    let renewal = this.renewals.get(stale.id)
    if (!renewal) {
      renewal = this.fresh().catch(e => {
        this.renewals.delete(stale.id)
        this.current = null
        throw e
      })
      this.renewals.set(stale.id, renewal)
      this.current = renewal
    }
    return renewal
  }

  private async load(): Promise<Creds> {
    const store = await within(this.storage(), null)
    const saved = store ? parseCreds(await within(store.get(STORAGE_KEY), '')) : null
    return saved ?? this.fresh()
  }

  private async fresh(): Promise<Creds> {
    const creds = await this.register()
    // If storage fails the app still works: it registers again on the next launch.
    const store = await within(this.storage(), null)
    if (store) await within(store.set(STORAGE_KEY, JSON.stringify(creds)), false)
    return creds
  }
}
