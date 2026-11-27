// The HTTP server as a factory, so tests can listen on port 0 with a fake lock and routes.
// Everything a request does, including parsing its URL, runs inside one try: a request this
// server cannot understand is answered, never an unhandled rejection that ends the process.

import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { Lock } from './lock.ts'
import { errorReply, readJsonBody } from './body.ts'
import { MAX_PCM_BYTES } from './stt.ts'
import type { Handler } from './routes.ts'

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

export function createApp(deps: { lock: Lock; routes: Record<string, Handler> }): Server {
  const { lock, routes } = deps
  return createServer(async (req, res) => {
    const send = (status: number, json: unknown) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json))
    try {
      // The phone WebView enforces CORS on top of the app.json whitelist.
      for (const [name, value] of Object.entries(lock.corsHeaders(req.headers.origin, req.headers.host))) res.setHeader(name, value)
      if (req.method === 'OPTIONS') return res.writeHead(204).end()
      const host = lock.hostAllowed(req.headers.host)
      if (!host.ok) return send(host.status, host.json)
      const url = parseUrl(req.url)
      if (!url) return send(400, { error: 'Bad request target' })
      const route = `${req.method} ${url.pathname}`
      if (route === 'POST /device') {
        const r = lock.register(req.socket.remoteAddress ?? 'unknown')
        return r.ok ? send(200, r.creds) : send(r.status, r.json)
      }
      const handler = routes[route]
      if (!handler) return send(404, { error: `no route ${route}` })
      // Before the body is read, so a stranger cannot even upload audio.
      const gate = lock.admit(route, req.headers.authorization)
      if (!gate.ok) return send(gate.status, gate.json)
      let body: unknown
      if (route === 'POST /stt') body = await readRaw(req)
      else if (req.method === 'POST') {
        const read = await readJsonBody(req)
        if (!read.ok) return send(read.status, { error: read.error })
        body = read.value
      }
      const { status = 200, json } = await handler(body, { url, ...(gate.device ? { device: gate.device } : {}) })
      send(status, json)
    } catch (e) {
      console.error(e) // the full error stays in the server log
      if (res.headersSent) return void res.destroy()
      const reply = errorReply(e)
      send(reply.status, reply.json)
    }
  })
}

/** The request target as a URL, or null when it cannot be parsed (an absolute-form target with a bad host throws). */
function parseUrl(target: string | undefined): URL | null {
  try {
    return new URL(target ?? '/', 'http://localhost')
  } catch {
    return null
  }
}
