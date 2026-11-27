// Calls to our server (server/src/index.ts). The only network origin the app
// uses, so app.json whitelists just this one.

import { validateSpec, type AppSpec } from '@appmaker/shared'
import { createStorage, pageStorage } from './host/storage.ts'
import { authHeader, DeviceIdentity, parseCreds, type Creds, type KeyValue } from './device.ts'

export const DEFAULT_SERVER_PORT = '8787'

/** Where our server is. VITE_SERVER_URL wins; otherwise the same machine that served this page, on the
 * server's port. So the glasses reach the laptop by whatever address the page came from, and a laptop
 * that changes network needs only a new QR code, not a rebuild. */
export function serverUrl(env: { VITE_SERVER_URL?: string; VITE_SERVER_PORT?: string } | undefined, page: { protocol: string; hostname: string } | undefined): string {
  if (env?.VITE_SERVER_URL) return env.VITE_SERVER_URL
  const port = env?.VITE_SERVER_PORT || DEFAULT_SERVER_PORT
  if (page && (page.protocol === 'http:' || page.protocol === 'https:') && page.hostname) {
    const host = page.hostname.includes(':') && !page.hostname.startsWith('[') ? `[${page.hostname}]` : page.hostname
    return `${page.protocol}//${host}:${port}`
  }
  return `http://localhost:${port}`
}

// `env` is undefined when this file runs under node:test instead of Vite, and so is `location`.
export const SERVER = serverUrl(import.meta.env as { VITE_SERVER_URL?: string; VITE_SERVER_PORT?: string } | undefined, typeof location === 'undefined' ? undefined : location)

// Imported lazily: the SDK needs the phone WebView, and this file also runs under node:test.
async function bridgeStorage(): Promise<KeyValue | null> {
  if (typeof window === 'undefined') return null // node:test: no WebView, no bridge
  const { waitForEvenAppBridge } = await import('@evenrealities/even_hub_sdk')
  return createStorage(await waitForEvenAppBridge(), pageStorage())
}

/** Every failed call to our server, with a message that is fit for the glasses (plan 002). */
export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when there was no answer at all (timeout, no network). */
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Longest wait per call. Generation can take a model call plus one repair round. */
export const TIMEOUT_MS = { device: 10_000, generate: 60_000, ask: 30_000, call: 20_000, stt: 30_000 } as const

/** The server's reason, in the order the server gives it: { error } on most routes, { errors } from /generate. */
function reason(json: unknown, label: string, status: number): string {
  const j = (json ?? {}) as { error?: unknown; errors?: unknown }
  if (typeof j.error === 'string' && j.error) return j.error
  if (Array.isArray(j.errors) && typeof j.errors[0] === 'string') return `${label} failed: ${j.errors[0]}`
  return `${label} failed (${status})`
}

/** Sends one request with a timeout and turns every failure into an ApiError. */
export async function request(
  label: string,
  send: (signal: AbortSignal) => Promise<Response>,
  timeoutMs: number,
): Promise<unknown> {
  let res: Response
  try {
    res = await send(AbortSignal.timeout(timeoutMs))
  } catch (e) {
    if (e instanceof ApiError) throw e
    const name = (e as Error)?.name
    if (name === 'TimeoutError' || name === 'AbortError') throw new ApiError('The server took too long to answer', 0)
    throw new ApiError('Cannot reach the server', 0)
  }
  const json: unknown = await res.json().catch(() => undefined) // a proxy error page is not JSON
  if (!res.ok) throw new ApiError(reason(json, label, res.status), res.status, json)
  return json
}

/** POST /device: a new anonymous identity. No body and no custom header, so the browser sends no preflight. */
async function registerDevice(): Promise<Creds> {
  const json = await request('Registering with the server', signal => fetch(`${SERVER}/device`, { method: 'POST', signal }), TIMEOUT_MS.device)
  const creds = parseCreds(json)
  if (!creds) throw new ApiError('The server sent no device identity', 200, json)
  return creds
}

const identity = new DeviceIdentity(bridgeStorage, registerDevice)

/** Every call to our server goes through here: it adds the device secret (issue #15), and
 * registers again once if the server no longer knows this device. */
export async function serverFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = (c: Creds) =>
    fetch(`${SERVER}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: authHeader(c) } })
  const creds = await identity.get()
  const res = await send(creds)
  return res.status === 401 ? send(await identity.renew(creds)) : res
}

// The server's own words (a daily limit, say) are clearer on the glasses than a status code.
async function post<T>(path: keyof typeof TIMEOUT_MS, label: string, body: unknown): Promise<T> {
  const json = await request(
    label,
    signal => serverFetch(`/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }),
    TIMEOUT_MS[path],
  )
  return (json ?? {}) as T
}

export type GenerateOutcome =
  | { kind: 'spec'; spec: AppSpec }
  | { kind: 'question'; question: string; options: string[] }
  | { kind: 'cannot'; reason: string; closest?: AppSpec }

const checkSpec = (spec: unknown): AppSpec => {
  const checked = validateSpec(spec)
  if (!checked.ok) throw new ApiError('The server sent an app that does not fit the glasses', 200, checked.errors)
  return checked.spec
}

/** Asks the server for an app, a question or an honest refusal. Validates any
 * spec again here: never trust the network. */
export async function generate(request: string, current?: AppSpec, answer?: string): Promise<GenerateOutcome> {
  const r = await post<{ spec?: unknown; question?: string; options?: string[]; cannot?: string; closest?: unknown }>('generate', 'Making the app', {
    request,
    current,
    answer,
  })
  if (r.spec !== undefined) return { kind: 'spec', spec: checkSpec(r.spec) }
  if (typeof r.question === 'string') return { kind: 'question', question: r.question, options: r.options ?? [] }
  if (typeof r.cannot === 'string') {
    // A bad closest is dropped, not fatal: the refusal itself is still true.
    const closest = r.closest === undefined ? undefined : validateSpec(r.closest)
    return { kind: 'cannot', reason: r.cannot, ...(closest?.ok ? { closest: closest.spec } : {}) }
  }
  throw new ApiError('The server sent an unknown reply', 200, r)
}

/** Sends raw PCM (16 kHz, signed 16-bit little-endian, mono) to the server and returns the words. */
export async function stt(pcm: Uint8Array): Promise<string> {
  const json = (await request(
    'Speech to text',
    signal => serverFetch('/stt', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pcm as BodyInit, signal }),
    TIMEOUT_MS.stt,
  )) as { text?: unknown } | undefined
  return typeof json?.text === 'string' ? json.text.trim() : ''
}

export const ask = async (prompt: string) => (await post<{ text?: string }>('ask', 'Asking the AI', { prompt })).text ?? ''

/** `code: 'not_paired'` means a Telegram connector needs this device paired first (see screens/telegram.ts). */
export type CallResult = { ok: boolean; text: string; code?: string }

export const call = (connector: string, args: Record<string, string>) => post<CallResult>('call', connector, { connector, args })

/** A short code for pairing this device's Telegram chat: the wearer sends it to the bot. */
export async function telegramPair(): Promise<{ code: string; botUsername: string }> {
  const json = (await request(
    'Connecting Telegram',
    signal => serverFetch('/telegram/pair', { method: 'POST', signal }),
    TIMEOUT_MS.call,
  )) as { code?: unknown; botUsername?: unknown } | undefined
  if (typeof json?.code !== 'string' || typeof json.botUsername !== 'string')
    throw new ApiError('The server sent no pairing code', 200, json)
  return { code: json.code, botUsername: json.botUsername }
}

export async function telegramStatus(): Promise<{ paired: boolean }> {
  const json = (await request('Checking Telegram', signal => serverFetch('/telegram/status', { signal }), TIMEOUT_MS.call)) as
    | { paired?: unknown }
    | undefined
  return { paired: json?.paired === true }
}
