// Locks the server to devices that registered with it (issue #15).
//
// Zero setup: on first run the glasses app calls POST /device and gets an anonymous id
// and secret, with no sign-up. Every other call carries them as
// `Authorization: Device <id>.<secret>`. The secret is the lock. CORS is extra: a page on
// another site cannot read our answers. The Host check stops DNS rebinding, where such a page
// points its own domain at this server so that CORS no longer applies.
// Daily caps per device bound what a leaked secret can cost.
//
// Honest limit: anyone who can reach the server can register a device. The per-IP cap
// on new devices slows that down, it does not stop it. The demo server runs locally.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { readJson, writeJsonAtomic } from './json-file.js'

/** Routes anyone may call: the health check, and registering a new device. */
export const PUBLIC_ROUTES = ['GET /health', 'POST /device'] as const

/** Routes that cost money or reach the outside world, each with its own daily cap. */
export const METERED = {
  'POST /generate': 'generate',
  'POST /ask': 'ask',
  'POST /stt': 'stt',
  'POST /call': 'call',
  // Starts the Telegram poller, so it counts against the same cap as connector calls.
  'POST /telegram/pair': 'call',
} as const
export type Meter = (typeof METERED)[keyof typeof METERED]

export interface LockConfig {
  /** Browser origins allowed by CORS. */
  origins: string[]
  /** Calls per device per UTC day. */
  caps: Record<Meter, number>
  /** New devices per IP address per UTC day. */
  newDevicesPerIp: number
  /** Where registered devices are kept, so a restart does not log every device out. No file: memory only. */
  file?: string
  /** Host names allowed besides localhost, IP addresses and .local names, e.g. a tunnel domain. */
  hosts: string[]
}

export const DEFAULTS: Omit<LockConfig, 'file'> = {
  origins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
  caps: { generate: 60, ask: 200, stt: 120, call: 60 },
  newDevicesPerIp: 50,
  hosts: [],
}

const positive = (raw: string | undefined, fallback: number) => {
  const n = Number(raw)
  return raw && Number.isInteger(n) && n > 0 ? n : fallback
}

const list = (raw: string | undefined) =>
  (raw ?? '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean)

export function lockConfig(env: NodeJS.ProcessEnv, file?: string): LockConfig {
  const origins = list(env.ALLOWED_ORIGINS)
  return {
    origins: origins.length ? origins : DEFAULTS.origins,
    caps: {
      generate: positive(env.DAILY_CAP_GENERATE, DEFAULTS.caps.generate),
      ask: positive(env.DAILY_CAP_ASK, DEFAULTS.caps.ask),
      stt: positive(env.DAILY_CAP_STT, DEFAULTS.caps.stt),
      call: positive(env.DAILY_CAP_CALL, DEFAULTS.caps.call),
    },
    newDevicesPerIp: positive(env.DAILY_CAP_NEW_DEVICES, DEFAULTS.newDevicesPerIp),
    hosts: list(env.ALLOWED_HOSTS).map(h => h.toLowerCase()),
    ...(file ? { file } : {}),
  }
}

// ---- devices --------------------------------------------------------------------

export interface Creds {
  id: string
  secret: string
}

// Only a hash of each secret is kept, so a copy of the file cannot be used to log in.
const hash = (secret: string) => createHash('sha256').update(secret).digest()

export class DeviceStore {
  private devices = new Map<string, Buffer>()

  constructor(private file?: string) {
    if (!file) return
    // A damaged file is kept aside by readJson; devices then register again by themselves.
    const saved = readJson(file)
    if (saved && typeof saved === 'object')
      for (const [id, h] of Object.entries(saved)) if (typeof h === 'string') this.devices.set(id, Buffer.from(h, 'hex'))
  }

  create(): Creds {
    // base64url has no '.', which separates the two parts in the header.
    const creds = { id: randomBytes(9).toString('base64url'), secret: randomBytes(24).toString('base64url') }
    this.devices.set(creds.id, hash(creds.secret))
    this.save()
    return creds
  }

  check(id: string, secret: string): boolean {
    const known = this.devices.get(id)
    return known !== undefined && timingSafeEqual(known, hash(secret))
  }

  private save() {
    if (!this.file) return
    writeJsonAtomic(this.file, Object.fromEntries([...this.devices].map(([id, h]) => [id, h.toString('hex')])))
  }
}

// ---- daily counts ---------------------------------------------------------------

/** Counts uses per key for the current UTC day. In memory: a restart resets the counts. */
export class DailyCounter {
  private day = ''
  private counts = new Map<string, number>()

  constructor(private now: () => Date = () => new Date()) {}

  /** Counts one use and returns true, or returns false when the key is already at its cap. */
  take(key: string, cap: number): boolean {
    const today = this.now().toISOString().slice(0, 10)
    if (today !== this.day) {
      this.day = today
      this.counts.clear()
    }
    const used = this.counts.get(key) ?? 0
    if (used >= cap) return false
    this.counts.set(key, used + 1)
    return true
  }
}

// ---- the lock -------------------------------------------------------------------

/** `device` is the authenticated device id, for routes that keep per-device data (Telegram pairing, say). */
export type Gate = { ok: true; device?: string } | { ok: false; status: 401 | 403 | 429; json: { error: string; code: string } }

/** The name in a Host header, without the port. IPv6 comes in brackets: [::1]:8787. */
export function hostName(header: string | undefined): string {
  const h = (header ?? '').trim().toLowerCase()
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']') > 0 ? h.indexOf(']') : undefined)
  return h.split(':')[0] ?? ''
}

/** True when `origin` is an http(s) page on the host this request was sent to. hostAllowed still
 * refuses a Host that is a name we do not know, so this never trusts a stranger's domain. */
export function sameHost(origin: string, host: string | undefined): boolean {
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  const name = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return (url.protocol === 'http:' || url.protocol === 'https:') && name !== '' && name === hostName(host)
}

/** Reads `Device <id>.<secret>`. Anything else is no credentials at all. */
export function parseAuth(header: string | undefined): Creds | null {
  const m = /^Device ([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{1,128})$/.exec(header?.trim() ?? '')
  return m ? { id: m[1]!, secret: m[2]! } : null
}

export class Lock {
  constructor(
    readonly config: LockConfig,
    private store = new DeviceStore(config.file),
    private counter = new DailyCounter(),
  ) {}

  /** CORS headers for a request from `origin` to `host`. An origin gets them when it is listed, or when
   * it is a page on this same machine (same host name, another port): the app's default server is
   * "the host that served me", so a laptop that changes network keeps working without a new list.
   * Any other origin gets none, so the browser blocks it. */
  corsHeaders(origin: string | undefined, host?: string): Record<string, string> {
    const base = {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    }
    return origin && (this.config.origins.includes(origin) || sameHost(origin, host)) ? { ...base, 'Access-Control-Allow-Origin': origin } : base
  }

  /** DNS rebinding always arrives with the attacker's own domain in Host. So an IP address, localhost,
   * a .local name or a listed name is fine, and any other name is refused. A .local name (the Mac's
   * Bonjour name, MacBook-Air-4.local) is resolved on the local network only, never through an
   * attacker's DNS, and it stays the same when the Mac changes network, where the IP does not.
   * Vite accepts the same names (runtime/vite.config.ts). */
  hostAllowed(header: string | undefined): Gate {
    const name = hostName(header)
    if (name === 'localhost' || isIP(name) !== 0 || name.endsWith('.local') || this.config.hosts.includes(name)) return { ok: true }
    return { ok: false, status: 403, json: { error: `Unknown host ${name || '(none)'}: add it to ALLOWED_HOSTS`, code: 'host' } }
  }

  /** POST /device: a new anonymous identity, or 429 when this IP made too many today. */
  register(ip: string): { ok: true; creds: Creds } | Extract<Gate, { ok: false }> {
    if (!this.counter.take(`new-device:${ip}`, this.config.newDevicesPerIp))
      return { ok: false, status: 429, json: { error: 'Too many new devices from this network today', code: 'cap' } }
    return { ok: true, creds: this.store.create() }
  }

  /** Every other route: the device must be known, and metered routes must be under their daily cap. */
  admit(route: string, authorization: string | undefined): Gate {
    if ((PUBLIC_ROUTES as readonly string[]).includes(route)) return { ok: true }
    const creds = parseAuth(authorization)
    if (!creds || !this.store.check(creds.id, creds.secret))
      // `code: device` tells the app to register again: the server may simply have lost its device file.
      return { ok: false, status: 401, json: { error: 'This device is not registered with the server', code: 'device' } }
    const meter = METERED[route as keyof typeof METERED]
    if (meter && !this.counter.take(`${meter}:${creds.id}`, this.config.caps[meter]))
      return {
        ok: false,
        status: 429,
        json: { error: `Daily limit reached (${this.config.caps[meter]} ${meter} calls). Try again tomorrow.`, code: 'cap' },
      }
    return { ok: true, device: creds.id }
  }
}
