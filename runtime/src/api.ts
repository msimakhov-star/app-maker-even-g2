// Calls to our server (server/src/index.ts). The only network origin the app
// uses, so app.json whitelists just this one.

import { validateSpec, type AppSpec } from '@appmaker/shared'

export const SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? 'http://localhost:8787'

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

/** Asks the server for an app. Validates again here: never trust the network. */
export async function generate(request: string, current?: AppSpec): Promise<AppSpec> {
  const { spec } = await post<{ spec: unknown }>('/generate', { request, current })
  const checked = validateSpec(spec)
  if (!checked.ok) throw Object.assign(new Error('server sent an invalid spec'), { details: checked.errors })
  return checked.spec
}

export const ask = async (prompt: string) => (await post<{ text: string }>('/ask', { prompt })).text

export const call = (connector: string, args: Record<string, string>) =>
  post<{ ok: boolean; text: string }>('/call', { connector, args })
