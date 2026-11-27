import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTranscript, DEFAULT_PROMPT, MAX_PCM_BYTES, NO_PROVIDER_ERROR, pcmToWav, pickStt, transcribePcm, type Stt } from '../src/stt.ts'

const pcm = (n: number) => Buffer.alloc(n)

test('WAV header is correct', () => {
  const wav = pcmToWav(pcm(100))
  assert.equal(wav.length, 144)
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(4), 136)
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(wav.readUInt16LE(20), 1)
  assert.equal(wav.readUInt16LE(22), 1)
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.equal(wav.readUInt32LE(28), 32000)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.toString('ascii', 36, 40), 'data')
  assert.equal(wav.readUInt32LE(40), 100)
})

test('guards: empty, odd, too long', async () => {
  for (const bad of [pcm(0), pcm(3), pcm(MAX_PCM_BYTES + 2), undefined, 'text']) {
    const r = await transcribePcm(bad, null)
    assert.equal(r.ok, false)
    assert.equal(!r.ok && r.status, 400)
  }
  assert.equal((await transcribePcm(pcm(MAX_PCM_BYTES), pickStt({ STT_FAKE_TEXT: 'x' }))).ok, true)
})

test('no provider: 503 with a one-line error, never fake text', async () => {
  assert.equal(pickStt({}), null)
  assert.deepEqual(await transcribePcm(pcm(10), null), { ok: false, status: 503, error: NO_PROVIDER_ERROR })
})

test('STT_FAKE_TEXT is an opt-in stand-in; a real key wins over it', async () => {
  const fake = pickStt({ STT_FAKE_TEXT: 'milk' })
  assert.deepEqual(await transcribePcm(pcm(10), fake), { ok: true, text: 'milk' })
  assert.equal((await transcribePcm(pcm(3), fake)).ok, false)
  assert.equal(pickStt({ STT_API_KEY: 'k', STT_FAKE_TEXT: 'milk' })?.name, 'stt:whisper-large-v3-turbo')
})

test('fake provider gets a WAV and its text comes back', async () => {
  let got: Buffer | undefined
  const fake: Stt = { name: 'fake', transcribe: async wav => ((got = wav), 'hello') }
  assert.deepEqual(await transcribePcm(pcm(10), fake), { ok: true, text: 'hello' })
  assert.equal(got?.toString('ascii', 0, 4), 'RIFF')
})

test('provider error becomes a clean error, not a throw', async () => {
  const fake: Stt = { name: 'fake', transcribe: async () => { throw new Error('boom') } }
  assert.deepEqual(await transcribePcm(pcm(10), fake), { ok: false, status: 502, error: 'boom' })
})

test('HTTP provider: request shape, success, failures', async () => {
  let url = '', auth = '', form: FormData | undefined
  const ok = (async (u: string, init: RequestInit) => {
    url = u
    auth = (init.headers as Record<string, string>).Authorization ?? ''
    form = init.body as FormData
    return new Response(JSON.stringify({ text: ' hi there ' }))
  }) as unknown as typeof fetch
  const stt = pickStt({ STT_API_KEY: 'k' }, ok)!
  assert.equal(await stt.transcribe(pcmToWav(pcm(4))), 'hi there')
  assert.equal(url, 'https://api.groq.com/openai/v1/audio/transcriptions')
  assert.equal(auth, 'Bearer k')
  assert.equal(form?.get('model'), 'whisper-large-v3-turbo')
  assert.ok(form?.get('file') instanceof Blob)
  // The prompt of app words goes with every request; STT_PROMPT replaces it, and empty sends none.
  assert.equal(form?.get('prompt'), DEFAULT_PROMPT)
  await pickStt({ STT_API_KEY: 'k', STT_PROMPT: 'Gym words: sets, reps.' }, ok)!.transcribe(pcmToWav(pcm(4)))
  assert.equal(form?.get('prompt'), 'Gym words: sets, reps.')
  await pickStt({ STT_API_KEY: 'k', STT_PROMPT: '' }, ok)!.transcribe(pcmToWav(pcm(4)))
  assert.equal(form?.get('prompt'), null)

  const custom = pickStt({ STT_API_KEY: 'k', STT_BASE_URL: 'https://x.test/v1/', STT_MODEL: 'm' }, ok)!
  await custom.transcribe(pcmToWav(pcm(4)))
  assert.equal(url, 'https://x.test/v1/audio/transcriptions')
  assert.equal(form?.get('model'), 'm')

  const status = (s: number) => pickStt({ STT_API_KEY: 'k' }, (async () => new Response('{}', { status: s })) as unknown as typeof fetch)!
  await assert.rejects(status(401).transcribe(Buffer.alloc(0)), /rejected the API key/)
  await assert.rejects(status(429).transcribe(Buffer.alloc(0)), /rate limit/)
  await assert.rejects(status(500).transcribe(Buffer.alloc(0)), /error 500/)
  const down = pickStt({ STT_API_KEY: 'k' }, (async () => { throw new TypeError('x') }) as unknown as typeof fetch)!
  await assert.rejects(down.transcribe(Buffer.alloc(0)), /Could not reach/)
  const slow = pickStt({ STT_API_KEY: 'k' }, (async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }) }) as unknown as typeof fetch)!
  await assert.rejects(slow.transcribe(Buffer.alloc(0)), /timed out/)
})

test('cleanTranscript: non-speech annotations are not the wearer\'s words', () => {
  // What whisper.cpp really answered for silence and noise (25 Nov).
  assert.equal(cleanTranscript(' [BLANK_AUDIO]\n'), '')
  assert.equal(cleanTranscript(' (water splashing)\n'), '')
  assert.equal(cleanTranscript(' .\n'), '')
  assert.equal(cleanTranscript('*sighs*'), '')
  assert.equal(cleanTranscript(''), '')
  // Real speech is kept as it is, apart from the outer spaces.
  assert.equal(cleanTranscript(' Oat milk.\n'), 'Oat milk.')
  assert.equal(cleanTranscript('a 30 second rest timer'), 'a 30 second rest timer')
  assert.equal(cleanTranscript('7'), '7')
  assert.equal(cleanTranscript('Молоко'), 'Молоко')
  // An annotation in the middle of speech goes, the speech stays.
  assert.equal(cleanTranscript('milk [door slams] and eggs'), 'milk and eggs')
})

test('silence from the provider comes back as empty text, not as words', async () => {
  const silent: Stt = { name: 'fake', transcribe: async () => ' [BLANK_AUDIO]\n' }
  assert.deepEqual(await transcribePcm(Buffer.alloc(10), silent), { ok: true, text: '' })
})
