// Backend for the app maker. The glasses app talks only to this server, so
// app.json needs one whitelist entry and no key ever ships to the phone.
//
// Locked (issue #15, see lock.ts): every route except /health and /device needs
// `Authorization: Device <id>.<secret>`, or it answers 401 { error, code: 'device' }.
// Over a daily cap: 429 { error, code: 'cap' }. CORS allows only ALLOWED_ORIGINS. A Host that is
// not localhost, an IP address or in ALLOWED_HOSTS gets 403 { code: 'host' } (DNS rebinding).
//
// Endpoints (the runtime depends on these shapes, see runtime/src/api.ts):
//   GET  /health                                   -> { ok: true }
//   POST /device   (no body)                       -> { id, secret }   (anonymous, once per install)
//   POST /generate { request, current?, answer? }  -> 200 { spec }
//                                                     | 200 { question, options }  (one clarifying question, 2 or 3 options)
//                                                     | 200 { cannot, closest? }   (cannot = one-line reason, closest = a spec)
//                                                     | 422 { errors }
//        current = edit this app. answer = the user's pick for an earlier question.
//   POST /ask      { prompt }                      -> { text }
//   POST /call     { connector, args }             -> { ok, text }
//   POST /telegram/pair (no body)                  -> { code, botUsername } | 503 { error }
//   GET  /telegram/status                          -> { paired }
//        Telegram is always tied to the authenticated device, never to an id in the request,
//        so one device can never read or post to another device's chat.
//   POST /stt      raw PCM s16le 16 kHz mono body  -> { text }

import './env.ts' // first: loads server/.env before any module below reads it
import { createServer, type IncomingMessage } from 'node:http'
import { fileURLToPath } from 'node:url'
import { Lock, lockConfig } from './lock.ts'
import { errorReply, readJsonBody } from './body.ts'
import { generateApp } from './generate.ts'
import { askAi } from './ask.ts'
import { reminders, runConnector } from './connectors.ts'
import { telegram } from './telegram.ts'
import { MAX_PCM_BYTES, transcribePcm } from './stt.ts'


const PORT = Number(process.env.PORT ?? 8787)
// Registered devices live in server/data/ (gitignored), so a restart keeps everyone logged in.
const lock = new Lock(lockConfig(process.env, fileURLToPath(new URL('../data/devices.json', import.meta.url))))

/** url: the parsed request URL. device: the authenticated device id, from the lock. */
type Handler = (body: unknown, ctx: { url: URL; device?: string }) => Promise<{ status?: number; json: unknown }>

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
  'POST /call': async (body, { device }) => {
    const { connector, args } = (body ?? {}) as { connector?: unknown; args?: unknown }
    if (typeof connector !== 'string') return { status: 400, json: { ok: false, text: 'connector: required string' } }
    return { json: await runConnector(connector, (args ?? {}) as Record<string, string>, device) }
  },
  'POST /telegram/pair': async (_b, { device }) => {
    if (!device) return { status: 401, json: { error: 'This device is not registered with the server' } }
    const r = await telegram.pair(device)
    return r.ok ? { json: { code: r.code, botUsername: r.botUsername } } : { status: 503, json: { error: r.error } }
  },
  'GET /telegram/status': async (_b, { device }) => ({ json: telegram.status(device ?? '') }),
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
  // The phone WebView enforces CORS on top of the app.json whitelist.
  for (const [name, value] of Object.entries(lock.corsHeaders(req.headers.origin))) res.setHeader(name, value)
  if (req.method === 'OPTIONS') return res.writeHead(204).end()
  const url = new URL(req.url ?? '/', 'http://localhost')
  const path = url.pathname
  const handler = routes[`${req.method} ${path}`]
  const send = (status: number, json: unknown) =>
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json))
  const host = lock.hostAllowed(req.headers.host)
  if (!host.ok) return send(host.status, host.json)
  if (`${req.method} ${path}` === 'POST /device') {
    const r = lock.register(req.socket.remoteAddress ?? 'unknown')
    return r.ok ? send(200, r.creds) : send(r.status, r.json)
  }
  if (!handler) return send(404, { error: `no route ${req.method} ${path}` })
  // Before the body is read, so a stranger cannot even upload audio.
  const gate = lock.admit(`${req.method} ${path}`, req.headers.authorization)
  if (!gate.ok) return send(gate.status, gate.json)
  try {
    let body: unknown
    if (req.method === 'POST' && path === '/stt') body = await readRaw(req)
    else if (req.method === 'POST') {
      const read = await readJsonBody(req)
      if (!read.ok) return send(read.status, { error: read.error })
      body = read.value
    }
    const { status = 200, json } = await handler(body, { url, ...(gate.device ? { device: gate.device } : {}) })
    send(status, json)
  } catch (e) {
    console.error(e) // the full error stays in the server log
    const reply = errorReply(e)
    send(reply.status, reply.json)
  }
})

server.listen(PORT, () =>
  console.log(`app maker server on http://localhost:${PORT}, allowed origins: ${lock.config.origins.join(', ')}`),
)
// Reminders saved before a restart are scheduled again (#17).
reminders.start()
// Answer /help, /reminders, /cancel and /unpair while a chat is paired (#84).
telegram.start()
