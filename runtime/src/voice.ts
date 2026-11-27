// Pure helpers for voice capture. No SDK or DOM imports, so they run under node:test.
// The microphone itself is driven from main.ts.

export const SAMPLE_RATE = 16000
export const MAX_SECONDS = 15 // hard cap for one recording
export const MIN_SECONDS = 0.5 // shorter than this is an accidental press
export const SILENCE_STOP_MS = 1500 // stop this long after the speaker goes quiet
// Give up when nobody speaks. Only the tap-to-stop flow runs this clock (the hold flow ends on release),
// and its wearer may hesitate before speaking, so it is longer than the silence after speech.
export const NO_SPEECH_MS = 10000
export const SPEECH_RMS = 300 // a chunk louder than this counts as speech

const BYTES_PER_SECOND = SAMPLE_RATE * 2 // 16-bit mono

/** Root mean square of signed 16-bit little-endian samples. A trailing odd byte is ignored. */
export function rms(pcm: Uint8Array): number {
  const n = Math.floor(pcm.length / 2)
  if (n === 0) return 0
  const view = new DataView(pcm.buffer, pcm.byteOffset, n * 2)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const s = view.getInt16(i * 2, true)
    sum += s * s
  }
  return Math.sqrt(sum / n)
}

export type StopReason = 'silence' | 'no_speech' | 'max'

export class Recording {
  private chunks: Uint8Array[] = []
  private total = 0
  private startedAt: number
  private lastLoudAt = 0
  private peakRms = 0
  heardSpeech = false
  /** The RMS of the last chunk added (the listening card's level meter reads it). */
  lastLevel = 0

  constructor(private now: () => number = () => performance.now()) {
    this.startedAt = now()
  }

  get peak(): number {
    return Math.round(this.peakRms)
  }

  add(pcm: Uint8Array): void {
    if (this.chunks.length === 0) this.startedAt = this.now() // the no-speech clock starts at the first audio
    this.chunks.push(pcm)
    this.total += pcm.length
    const level = rms(pcm)
    this.lastLevel = level
    if (level > this.peakRms) this.peakRms = level
    if (level > SPEECH_RMS) {
      this.heardSpeech = true
      this.lastLoudAt = this.now()
    }
  }

  /** Why the recording should end by itself now, or null to keep going. */
  shouldStop(autoSilence: boolean): StopReason | null {
    if (this.seconds() >= MAX_SECONDS) return 'max'
    if (!autoSilence) return null
    const now = this.now()
    if (this.heardSpeech) return now - this.lastLoudAt >= SILENCE_STOP_MS ? 'silence' : null
    return now - this.startedAt >= NO_SPEECH_MS ? 'no_speech' : null
  }

  // From the byte count, not the clock: timers drift and chunks can arrive in bursts.
  seconds(): number {
    return this.total / BYTES_PER_SECOND
  }

  bytes(): Uint8Array {
    const out = new Uint8Array(this.total)
    let at = 0
    for (const c of this.chunks) {
      out.set(c, at)
      at += c.length
    }
    return out
  }
}

/** How a recording ended: the wearer let go, tapped, cancelled, or the recorder stopped it. */
export type EndReason = 'release' | 'tap' | 'cancel' | StopReason

/** Why a recording is not usable. */
export type Miss = 'silent' | 'short' | 'cancelled'

/** Whether a finished recording is worth sending to speech to text, and if not, why not.
 * `acceptSilence` is a dev switch that skips the "nobody spoke" check. */
export function verdict(rec: Pick<Recording, 'bytes' | 'seconds' | 'heardSpeech'>, why: EndReason, acceptSilence: boolean): Miss | null {
  if (why === 'cancel') return 'cancelled'
  if (rec.bytes().length === 0) return 'silent'
  if (rec.seconds() < MIN_SECONDS) return 'short'
  if (!rec.heardSpeech && !acceptSilence) return 'silent'
  return null
}

/** Whole replies Whisper gives for silence or room noise: on 25 and 27 Nov silence came back from the
 * large model as "Thank you.". As an app request, or a change to one, such a reply means nothing was
 * said. Inside a made app it is kept: "Thank you" can be the very message the wearer wants sent. */
export const SILENCE_PHRASES = ['thank you', 'thank you very much', 'thanks for watching', 'thank you for watching', 'bye', 'you']

export function isSilencePhrase(text: string): boolean {
  const bare = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
  return SILENCE_PHRASES.includes(bare)
}
