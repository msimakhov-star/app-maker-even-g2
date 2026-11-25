// Calls to our server (server/src/index.ts). The only network origin the app
// uses, so app.json whitelists just this one.

import { validateSpec, type AppSpec } from '@appmaker/shared'

// `env` is undefined when this file runs under node:test instead of Vite.
export const SERVER = (import.meta.env?.VITE_SERVER_URL as string | undefined) ?? 'http://localhost:8787'

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${SERVER}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = (await res.json()) as T
  if (!res.ok) throw Object.assign(new Error(`${path} failed with ${res.status}`), { details: json })
  return json
}

export type GenerateOutcome =
  | { kind: 'spec'; spec: AppSpec }
  | { kind: 'question'; question: string; options: string[] }
  | { kind: 'cannot'; reason: string; closest?: AppSpec }

const checkSpec = (spec: unknown): AppSpec => {
  const checked = validateSpec(spec)
  if (!checked.ok) throw Object.assign(new Error('server sent an invalid spec'), { details: checked.errors })
  return checked.spec
}

/** Asks the server for an app, a question or an honest refusal. Validates any
 * spec again here: never trust the network. */
export async function generate(request: string, current?: AppSpec, answer?: string): Promise<GenerateOutcome> {
  const r = await post<{ spec?: unknown; question?: string; options?: string[]; cannot?: string; closest?: unknown }>('/generate', {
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
  throw new Error('server sent an unknown reply')
}

/** Sends raw PCM (16 kHz, signed 16-bit little-endian, mono) to the server and returns the words. */
export async function stt(pcm: Uint8Array): Promise<string> {
  const res = await fetch(`${SERVER}/stt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: pcm as BodyInit,
  })
  let json: { text?: unknown; error?: unknown } = {}
  try {
    json = (await res.json()) as typeof json
  } catch {
    // A non-JSON body (a proxy error page, say) still gets the generic message below.
  }
  if (!res.ok) {
    const message = typeof json.error === 'string' && json.error ? json.error : `Speech to text failed (${res.status})`
    throw Object.assign(new Error(message), { status: res.status })
  }
  return typeof json.text === 'string' ? json.text.trim() : ''
}

export const ask = async (prompt: string) => (await post<{ text: string }>('/ask', { prompt })).text

export const call = (connector: string, args: Record<string, string>) =>
  post<{ ok: boolean; text: string }>('/call', { connector, args })
