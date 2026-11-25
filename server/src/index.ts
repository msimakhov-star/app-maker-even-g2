// Backend for the app maker. The glasses app talks only to this server, so
// app.json needs one whitelist entry and no key ever ships to the phone.
//
// Endpoints (the runtime depends on these shapes, see runtime/src/api.ts):
//   GET  /health                                   -> { ok: true }
//   POST /generate { request, current?, answer? }  -> 200 { spec }
//                                                     | 200 { question, options }  (one clarifying question, 2 or 3 options)
//                                                     | 200 { cannot, closest? }   (cannot = one-line reason, closest = a spec)
//                                                     | 422 { errors }
//        current = edit this app. answer = the user's pick for an earlier question.
//   POST /ask      { prompt }                      -> { text }
//   POST /call     { connector, args, deviceId? }  -> { ok, text }
//   POST /telegram/pair { deviceId }               -> { code, botUsername } | 400/503 { error }
//   GET  /telegram/status?deviceId=                -> { paired }
//   POST /stt      raw PCM s16le 16 kHz mono body  -> { text }

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { generateApp } from './generate.ts'
import { askAi } from './ask.ts'
import { runConnector } from './connectors.ts'
import { telegram } from './telegram.ts'
import { MAX_PCM_BYTES, transcribePcm } from './stt.ts'

try {
  process.loadEnvFile(new URL('../.env', import.meta.url))
} catch {
  // no server/.env yet: everything runs on stubs
}

const PORT = Number(process.env.PORT ?? 8787)

type Handler = (body: unknown, url: URL) => Promise<{ status?: number; json: unknown }>

const routes: Record<string, Handler> = {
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
    return { json: { text: await askAi(prompt) } }
  },
  'POST /stt': async body => {
    const r = await transcribePcm(body)
    return r.ok ? { json: { text: r.text } } : { status: r.status, json: { error: r.error } }
  },
  'POST /call': async body => {
    const { connector, args, deviceId } = (body ?? {}) as { connector?: unknown; args?: unknown; deviceId?: unknown }
    if (typeof connector !== 'string') return { status: 400, json: { ok: false, text: 'connector: required string' } }
    return { json: await runConnector(connector, (args ?? {}) as Record<string, string>, typeof deviceId === 'string' ? deviceId : undefined) }
  },
  'POST /telegram/pair': async body => {
    const { deviceId } = (body ?? {}) as { deviceId?: unknown }
    if (typeof deviceId !== 'string' || !deviceId.trim()) return { status: 400, json: { error: 'deviceId: required string' } }
    const r = await telegram.pair(deviceId)
    return r.ok ? { json: { code: r.code, botUsername: r.botUsername } } : { status: 503, json: { error: r.error } }
  },
  'GET /telegram/status': async (_b, url) => {
    const deviceId = url.searchParams.get('deviceId')
    if (!deviceId) return { status: 400, json: { error: 'deviceId: required' } }
    return { json: telegram.status(deviceId) }
  },
}

function cors(res: ServerResponse) {
  // The phone WebView enforces CORS on top of the app.json whitelist.
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Max-Age', '86400')
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : undefined
}

/** Raw body for /stt. Stops reading past the limit so a huge upload cannot fill memory. */
async function readRaw(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    chunks.push(chunk as Buffer)
    size += (chunk as Buffer).length
    if (size > MAX_PCM_BYTES) break
  }
  return Buffer.concat(chunks)
}

const server = createServer(async (req, res) => {
  cors(res)
  if (req.method === 'OPTIONS') return res.writeHead(204).end()
  const url = new URL(req.url ?? '/', 'http://localhost')
  const path = url.pathname
  const handler = routes[`${req.method} ${path}`]
  const send = (status: number, json: unknown) =>
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json))
  if (!handler) return send(404, { error: `no route ${req.method} ${path}` })
  try {
    const { status = 200, json } = await handler(req.method === 'POST' ? (path === '/stt' ? await readRaw(req) : await readJson(req)) : undefined, url)
    send(status, json)
  } catch (e) {
    console.error(e)
    send(500, { error: (e as Error).message })
  }
})

server.listen(PORT, () => console.log(`app maker server on http://localhost:${PORT}`))
