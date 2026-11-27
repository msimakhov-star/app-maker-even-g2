// The endpoint table. Each handler validates its own input and answers 400 for a bad shape, so
// nothing reaches a model or a connector unchecked.

import { generateApp } from './generate.ts'
import { askAi } from './ask.ts'
import { runConnector } from './connectors.ts'
import { telegram } from './telegram.ts'
import { transcribePcm } from './stt.ts'

/** The longest /ask prompt. The runtime fills the spec's prompt with state values: a few hundred
 * characters of template plus at most a 20-row list of 60-character items (1,200) or a clipped
 * 200-character reply, and a page holds at most 1,000 characters of text. Real prompts stay well
 * under 2,000, so 4,000 never refuses one but stops a 256 KB paste being billed to the model. */
export const MAX_ASK_PROMPT_CHARS = 4000

// Every route but /health runs behind the lock, which always names the device; these guards only
// make that invariant visible to the type checker.
const NOT_REGISTERED = 'This device is not registered with the server'

/** url: the parsed request URL. device: the authenticated device id, from the lock. */
export type Handler = (body: unknown, ctx: { url: URL; device?: string }) => Promise<{ status?: number; json: unknown }>

export const routes: Record<string, Handler> = {
  'GET /health': async () => ({ json: { ok: true } }),
  'POST /generate': async body => {
    const { request, current, answer } = (body ?? {}) as { request?: unknown; current?: unknown; answer?: unknown }
    if (typeof request !== 'string' || !request.trim()) return { status: 400, json: { errors: ['request: required string'] } }
    if (answer !== undefined && typeof answer !== 'string') return { status: 400, json: { errors: ['answer: must be a string'] } }
    const r = await generateApp({ request, current, answer })
    if (r.kind === 'spec') return { json: { spec: r.spec } }
    if (r.kind === 'question') return { json: { question: r.question, options: r.options } }
    if (r.kind === 'cannot') return { json: { cannot: r.reason, ...(r.closest ? { closest: r.closest } : {}) } }
    return { status: 422, json: { errors: r.errors } }
  },
  'POST /ask': async body => {
    const { prompt } = (body ?? {}) as { prompt?: unknown }
    if (typeof prompt !== 'string' || !prompt.trim()) return { status: 400, json: { error: 'prompt: required string' } }
    if (prompt.length > MAX_ASK_PROMPT_CHARS) return { status: 400, json: { error: `prompt: at most ${MAX_ASK_PROMPT_CHARS} characters` } }
    return { json: { text: await askAi(prompt) } }
  },
  'POST /stt': async body => {
    const r = await transcribePcm(body)
    return r.ok ? { json: { text: r.text } } : { status: r.status, json: { error: r.error } }
  },
  'POST /call': async (body, { device }) => {
    const { connector, args = {} } = (body ?? {}) as { connector?: unknown; args?: unknown }
    if (typeof connector !== 'string') return { status: 400, json: { ok: false, text: 'connector: required string' } }
    if (!isStringRecord(args)) return { status: 400, json: { ok: false, text: 'args: must be an object of strings' } }
    if (!device) return { status: 401, json: { ok: false, text: NOT_REGISTERED } }
    return { json: await runConnector(connector, args, device) }
  },
  'POST /telegram/pair': async (_b, { device }) => {
    if (!device) return { status: 401, json: { error: NOT_REGISTERED } }
    const r = await telegram.pair(device)
    return r.ok ? { json: { code: r.code, botUsername: r.botUsername } } : { status: 503, json: { error: r.error } }
  },
  'GET /telegram/status': async (_b, { device }) => {
    if (!device) return { status: 401, json: { error: NOT_REGISTERED } }
    return { json: telegram.status(device) }
  },
}


function isStringRecord(v: unknown): v is Record<string, string> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'string')
}
