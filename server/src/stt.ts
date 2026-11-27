// Speech-to-text seam. The glasses send raw PCM; a hosted Whisper model turns
// it into text. Default host is Groq (OpenAI-compatible); STT_BASE_URL and
// STT_MODEL let OpenAI or any OpenAI-compatible host work too.
// No key set -> /stt answers 503. For offline development, STT_FAKE_TEXT=<text>
// in server/.env makes /stt return that text (opt-in, never the default).

export interface Stt {
  name: string
  /** Takes a complete WAV file, returns the spoken text. Throws a short, clean Error. */
  transcribe(wav: Buffer): Promise<string>
}

export const SAMPLE_RATE = 16000
/** 30 s of 16 kHz mono s16le. */
export const MAX_PCM_BYTES = 30 * SAMPLE_RATE * 2
export const TIMEOUT_MS = 20_000
export const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1'
export const DEFAULT_MODEL = 'whisper-large-v3-turbo'
export const NO_PROVIDER_ERROR = 'Speech-to-text is not set up: add STT_API_KEY to server/.env'
/** Whisper reads a prompt as the text spoken just before, so it leans towards these words. Measured on
 * 27 Nov against local whisper.cpp (large-v3-turbo), 20 phrases in 5 voices, 100 clips per condition
 * (server/eval/stt-bench.py): word errors fell from 16% to 13% on a quiet headset microphone and from
 * 56% to 45% with people talking nearby; on clean speech the change was within run-to-run noise.
 * Groq was not measured. STT_PROMPT replaces it; STT_PROMPT= (empty) sends none. */
export const DEFAULT_PROMPT = 'A small app for my glasses: a timer, a list, a counter, a reminder or a message.'

/** Wrap raw PCM s16le 16 kHz mono in a 44-byte WAV header, in memory. */
export function pcmToWav(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + pcm.length, 4)
  h.write('WAVE', 8)
  h.write('fmt ', 12)
  h.writeUInt32LE(16, 16) // fmt chunk size
  h.writeUInt16LE(1, 20) // PCM
  h.writeUInt16LE(1, 22) // mono
  h.writeUInt32LE(SAMPLE_RATE, 24)
  h.writeUInt32LE(SAMPLE_RATE * 2, 28) // byte rate
  h.writeUInt16LE(2, 32) // block align
  h.writeUInt16LE(16, 34) // bits per sample
  h.write('data', 36)
  h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

/** Returns a one-line error, or null when the audio is acceptable. */
export function checkPcm(pcm: unknown): string | null {
  if (!Buffer.isBuffer(pcm) || pcm.length === 0) return 'audio: empty body, send raw PCM s16le 16 kHz mono'
  if (pcm.length % 2 !== 0) return 'audio: odd byte count, PCM s16le needs 2 bytes per sample'
  if (pcm.length > MAX_PCM_BYTES) return 'audio: longer than 30 seconds'
  return null
}

export function pickStt(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Stt | null {
  if (!env.STT_API_KEY) return env.STT_FAKE_TEXT ? fakeStt(env.STT_FAKE_TEXT) : null
  return openAiCompatibleStt({
    apiKey: env.STT_API_KEY,
    baseUrl: env.STT_BASE_URL || DEFAULT_BASE_URL,
    model: env.STT_MODEL || DEFAULT_MODEL,
    prompt: (env.STT_PROMPT ?? DEFAULT_PROMPT).trim(),
    fetchImpl,
  })
}

function fakeStt(text: string): Stt {
  return { name: 'stt:fake', transcribe: async () => text }
}

type HttpStt = { apiKey: string; baseUrl: string; model: string; prompt: string; fetchImpl: typeof fetch }

function openAiCompatibleStt({ apiKey, baseUrl, model, prompt, fetchImpl }: HttpStt): Stt {
  return {
    name: `stt:${model}`,
    async transcribe(wav) {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav')
      form.append('model', model)
      form.append('response_format', 'json')
      if (prompt) form.append('prompt', prompt)
      let res: Response
      try {
        res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/audio/transcriptions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch (e) {
        const name = (e as Error).name
        if (name === 'TimeoutError' || name === 'AbortError') throw new Error('Speech-to-text timed out')
        throw new Error('Could not reach the speech-to-text service')
      }
      if (res.status === 401 || res.status === 403) throw new Error('Speech-to-text rejected the API key')
      if (res.status === 429) throw new Error('Speech-to-text rate limit reached, try again shortly')
      if (!res.ok) throw new Error(`Speech-to-text error ${res.status}`)
      const j = (await res.json().catch(() => null)) as { text?: unknown } | null
      if (!j || typeof j.text !== 'string') throw new Error('Speech-to-text gave an unreadable reply')
      return j.text.trim()
    },
  }
}

export type SttResult = { ok: true; text: string } | { ok: false; status: number; error: string }

/** Speech models describe what they hear when nobody speaks. Measured on 25 Nov with whisper.cpp:
 * silence came back as "[BLANK_AUDIO]", loud noise as "(water splashing)" and as ".".
 * Those are not the wearer's words. Without this they would become an app request, or an item
 * on a shopping list. Annotations in brackets, parentheses or asterisks are removed, and what
 * is left must contain a letter or a digit: otherwise nothing was said and the text is ''. */
export function cleanTranscript(text: string): string {
  const spoken = text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return /[\p{L}\p{N}]/u.test(spoken) ? spoken : ''
}

/** Whole /stt flow: guard, wrap in WAV, call the provider (or the opt-in fake), clean the text. Never throws. */
export async function transcribePcm(pcm: unknown, stt: Stt | null = pickStt()): Promise<SttResult> {
  const bad = checkPcm(pcm)
  if (bad) return { ok: false, status: 400, error: bad }
  if (!stt) return { ok: false, status: 503, error: NO_PROVIDER_ERROR }
  try {
    return { ok: true, text: cleanTranscript(await stt.transcribe(pcmToWav(pcm as Buffer))) }
  } catch (e) {
    return { ok: false, status: 502, error: (e as Error).message }
  }
}
