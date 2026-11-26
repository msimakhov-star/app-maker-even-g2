// Reading request bodies safely (audit finding 10, issue #15): a size cap so one request
// cannot fill memory, and a malformed body is the caller's mistake (400), not a server crash (500).

/** JSON bodies are small: the largest is /generate with the current spec. */
export const MAX_JSON_BYTES = 256 * 1024

export type Body = { ok: true; value: unknown } | { ok: false; status: 400 | 413; error: string }

export async function readJsonBody(stream: AsyncIterable<Uint8Array>, max = MAX_JSON_BYTES): Promise<Body> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > max) return { ok: false, status: 413, error: `Request is too large (over ${Math.round(max / 1024)} KB)` }
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw.trim()) return { ok: true, value: undefined }
  try {
    return { ok: true, value: JSON.parse(raw) }
  } catch {
    return { ok: false, status: 400, error: 'Body is not valid JSON' }
  }
}

/** An error whose message is safe and useful to show the wearer (a model rate limit, say).
 * Any other error becomes a generic 500, so internal details never leave the server. */
export class PublicError extends Error {
  constructor(
    message: string,
    readonly status = 500,
  ) {
    super(message)
  }
}

export const GENERIC_500 = 'The server hit an error. Try again.'

export function errorReply(e: unknown): { status: number; json: { error: string } } {
  return e instanceof PublicError ? { status: e.status, json: { error: e.message } } : { status: 500, json: { error: GENERIC_500 } }
}
