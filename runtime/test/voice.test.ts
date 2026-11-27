import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_SECONDS, NO_SPEECH_MS, Recording, SAMPLE_RATE, SILENCE_STOP_MS, isSilencePhrase, rms } from '../src/voice.ts'
import { stt } from '../src/api.ts'

/** `ms` of constant-amplitude 16-bit little-endian samples. */
function chunk(amplitude: number, ms: number): Uint8Array {
  const n = Math.round((SAMPLE_RATE * ms) / 1000)
  const view = new DataView(new ArrayBuffer(n * 2))
  for (let i = 0; i < n; i++) view.setInt16(i * 2, amplitude, true)
  return new Uint8Array(view.buffer)
}

const LOUD = 2000
const QUIET = 50

function clocked() {
  let t = 0
  const rec = new Recording(() => t)
  return { rec, at: (ms: number) => void (t = ms) }
}

test('rms: silence is 0', () => {
  assert.equal(rms(new Uint8Array(100)), 0)
  assert.equal(rms(new Uint8Array(0)), 0)
})

test('rms: a constant amplitude gives that amplitude, positive or negative', () => {
  assert.equal(rms(chunk(1000, 20)), 1000)
  assert.equal(rms(chunk(-1000, 20)), 1000)
})

test('rms: an odd trailing byte is ignored', () => {
  const even = chunk(1000, 10)
  const odd = new Uint8Array(even.length + 1)
  odd.set(even)
  odd[odd.length - 1] = 0x7f
  assert.equal(rms(odd), 1000)
})

test('rms: works on a view that does not start at the buffer start', () => {
  const body = chunk(1000, 10)
  const padded = new Uint8Array(body.length + 3)
  padded.set(body, 3)
  assert.equal(rms(padded.subarray(3)), 1000)
})

test('Recording: seconds come from the byte count', () => {
  const { rec } = clocked()
  rec.add(chunk(QUIET, 500))
  rec.add(chunk(QUIET, 250))
  assert.equal(rec.seconds(), 0.75)
})

test('Recording: heardSpeech and peak', () => {
  const { rec } = clocked()
  rec.add(chunk(QUIET, 100))
  assert.equal(rec.heardSpeech, false)
  assert.equal(rec.peak, QUIET)
  rec.add(chunk(LOUD, 100))
  assert.equal(rec.heardSpeech, true)
  assert.equal(rec.peak, LOUD)
  rec.add(chunk(QUIET, 100))
  assert.equal(rec.peak, LOUD)
})

test('Recording: stops at the maximum length, with or without autoSilence', () => {
  const { rec } = clocked()
  rec.add(chunk(LOUD, (MAX_SECONDS - 1) * 1000))
  assert.equal(rec.shouldStop(false), null)
  rec.add(chunk(LOUD, 1000))
  assert.equal(rec.shouldStop(false), 'max')
  assert.equal(rec.shouldStop(true), 'max')
})

test('Recording: silence ends it 1500 ms after the last loud chunk, not before', () => {
  const { rec, at } = clocked()
  at(1000)
  rec.add(chunk(LOUD, 100))
  at(1000 + SILENCE_STOP_MS - 1)
  assert.equal(rec.shouldStop(true), null)
  at(1000 + SILENCE_STOP_MS)
  assert.equal(rec.shouldStop(true), 'silence')
})

test('Recording: quiet chunks do not push the silence deadline back', () => {
  const { rec, at } = clocked()
  rec.add(chunk(LOUD, 100))
  at(1000)
  rec.add(chunk(QUIET, 100))
  at(SILENCE_STOP_MS)
  assert.equal(rec.shouldStop(true), 'silence')
})

test('Recording: a new loud chunk restarts the silence timer', () => {
  const { rec, at } = clocked()
  rec.add(chunk(LOUD, 100))
  at(1000)
  rec.add(chunk(LOUD, 100))
  at(1000 + SILENCE_STOP_MS - 1)
  assert.equal(rec.shouldStop(true), null)
})

test('Recording: no_speech after 10000 ms of quiet chunks', () => {
  assert.equal(NO_SPEECH_MS, 10000)
  const { rec, at } = clocked()
  rec.add(chunk(QUIET, 100))
  at(NO_SPEECH_MS - 1)
  assert.equal(rec.shouldStop(true), null)
  at(NO_SPEECH_MS)
  assert.equal(rec.shouldStop(true), 'no_speech')
})

test('Recording: no_speech also fires when no chunk ever arrives', () => {
  const { rec, at } = clocked()
  at(NO_SPEECH_MS)
  assert.equal(rec.shouldStop(true), 'no_speech')
})

test('Recording: without autoSilence neither silence nor no_speech fires', () => {
  const quiet = clocked()
  quiet.rec.add(chunk(QUIET, 100))
  quiet.at(NO_SPEECH_MS * 10)
  assert.equal(quiet.rec.shouldStop(false), null)

  const spoke = clocked()
  spoke.rec.add(chunk(LOUD, 100))
  spoke.at(SILENCE_STOP_MS * 10)
  assert.equal(spoke.rec.shouldStop(false), null)
})

test('Recording: bytes() joins the chunks in order', () => {
  const { rec } = clocked()
  rec.add(Uint8Array.of(1, 2))
  rec.add(Uint8Array.of(3, 4, 5, 6))
  rec.add(Uint8Array.of(7, 8))
  assert.deepEqual([...rec.bytes()], [1, 2, 3, 4, 5, 6, 7, 8])
})

// ---- stt() with a stubbed fetch -------------------------------------------------

/** Answers POST /device with a test identity (the server lock, #15) and every other call with `reply`. */
async function withFetch<T>(reply: Response, run: (calls: { url: string; init?: RequestInit }[]) => Promise<T>): Promise<T> {
  const original = globalThis.fetch
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/device')) return json({ id: 'dev1', secret: 'sec1' })
    calls.push({ url, init })
    return reply
  }) as typeof fetch
  try {
    return await run(calls)
  } finally {
    globalThis.fetch = original
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

test('stt: posts the raw bytes and returns the trimmed text', async () => {
  const pcm = Uint8Array.of(1, 2, 3, 4)
  await withFetch(json({ text: '  count my push-ups \n' }), async calls => {
    assert.equal(await stt(pcm), 'count my push-ups')
    assert.match(calls[0]!.url, /\/stt$/)
    assert.equal(calls[0]!.init?.method, 'POST')
    assert.equal((calls[0]!.init?.headers as Record<string, string>)['Content-Type'], 'application/octet-stream')
    assert.equal((calls[0]!.init?.headers as Record<string, string>).Authorization, 'Device dev1.sec1')
    assert.equal(calls[0]!.init?.body, pcm)
  })
})

test("stt: an error reply throws the server's message and the status", async () => {
  await withFetch(json({ error: 'Audio is too short' }, 400), async () => {
    await assert.rejects(stt(Uint8Array.of(0, 0)), (e: Error & { status?: number }) => {
      assert.equal(e.message, 'Audio is too short')
      assert.equal(e.status, 400)
      return true
    })
  })
})

test('stt: a non-JSON error body falls back to a generic message', async () => {
  await withFetch(new Response('<html>Bad gateway</html>', { status: 502 }), async () => {
    await assert.rejects(stt(Uint8Array.of(0, 0)), (e: Error & { status?: number }) => {
      assert.equal(e.message, 'Speech to text failed (502)')
      assert.equal(e.status, 502)
      return true
    })
  })
})

test("isSilencePhrase: Whisper's words for silence, alone, and nothing else", () => {
  for (const silence of [' Thank you.\n', 'Thanks for watching!', 'thank you very much', ' you', 'Bye.']) assert.equal(isSilencePhrase(silence), true, silence)
  for (const real of ['Tell Anna thank you', 'A thank you card list', 'A 30 second rest timer', '']) assert.equal(isSilencePhrase(real), false, real)
})
