// Small animations on host cards, kept cheap on Bluetooth: one moving part per card, and every
// frame is ONE awaited in-place text write (never a rebuild). The next frame is worked out from
// the time elapsed after the previous write resolved, so a slow link skips frames instead of
// building a queue. Whoever starts an animation stops it on an input its screen acts on, any screen change and
// when the work it stands for is finished.

/** Off switch for the busy card's cycling dots. With it off, the busy title ends in a static "...". */
export const ANIMATE_DOTS = true
export const DOTS_MS = 350
/** The frames, by elapsed time: "", " ·", " ··", " ···". Moving glyphs go at the end of the line:
 * the font is proportional, so nothing after them shifts. */
export const DOT_FRAMES = ['', ' ·', ' ··', ' ···'] as const
export const dotsFrame = (elapsedMs: number) => DOT_FRAMES[Math.floor(elapsedMs / DOTS_MS) % DOT_FRAMES.length]!

export interface Clock {
  now(): number
  /** Resolves after `ms`; `cancel` drops the pending wait so nothing keeps running after a stop. */
  wait(ms: number): { done: Promise<void>; cancel(): void }
}

export const realClock: Clock = {
  now: () => performance.now(),
  wait(ms) {
    let timer: ReturnType<typeof setTimeout> | undefined
    let resolve!: () => void
    const done = new Promise<void>(r => {
      resolve = r
      timer = setTimeout(r, ms)
    })
    return {
      done,
      cancel() {
        clearTimeout(timer)
        resolve()
      },
    }
  },
}

export interface Animation {
  stop(): void
  /** Resolves when the loop has ended (tests wait for it). */
  ended: Promise<void>
}

/** Runs a frame loop: `frame(elapsed)` gives the text for that moment, and `write` puts it on the
 * glasses (false: the page is gone, so the loop ends). The text drawn before the start is
 * `frame(0)`. After stop() no new write starts; one already in flight is dropped by the display
 * when the screen has changed meanwhile (Display.update). */
export function animate(frame: (elapsedMs: number) => string, periodMs: number, write: (text: string) => Promise<boolean>, clock: Clock = realClock): Animation {
  let stopped = false
  let pending: { cancel(): void } | undefined
  const start = clock.now()
  let shown = frame(0)
  const ended = (async () => {
    while (!stopped) {
      const elapsed = clock.now() - start
      const w = clock.wait(periodMs - (elapsed % periodMs))
      pending = w
      await w.done
      pending = undefined
      if (stopped) return
      const next = frame(clock.now() - start)
      if (next === shown) continue
      const ok = await write(next)
      if (!ok) return
      shown = next
    }
  })()
  return {
    stop() {
      stopped = true
      pending?.cancel()
    },
    ended,
  }
}

/** Off switch for the level meter on the listening card. With it off the card has no meter line. */
export const LEVEL_METER = true
/** At most this many meter writes per second: the microphone audio shares the Bluetooth link. */
export const METER_PER_SECOND = 5
export const METER_COLUMNS = 24
/** Block glyphs, all one width, so the line never shifts (the font is proportional otherwise). */
export const METER_GLYPHS = '▁▂▃▄▅▆▇█'
/** Loudness (RMS of 16-bit samples) at the bottom and at the top of the meter. Log scale: a room is
 * about 30, speech crosses SPEECH_RMS (300); in the simulator a voice from the laptop speaker peaked near 1100. */
const METER_FLOOR = 40
const METER_TOP = 3000

/** The glyph for one RMS level. */
export function meterGlyph(level: number): string {
  const x = (Math.log10(Math.max(level, 1)) - Math.log10(METER_FLOOR)) / (Math.log10(METER_TOP) - Math.log10(METER_FLOOR))
  const i = Math.round(Math.min(1, Math.max(0, x)) * (METER_GLYPHS.length - 1))
  return METER_GLYPHS[i]!
}

export const QUIET_METER = METER_GLYPHS[0]!.repeat(METER_COLUMNS)

/** The meter's text: one column per frame, scrolling left, newest at the right end. Fed per audio
 * chunk with a level already worked out (O(chunk), in Recording.add); it only remembers the loudest
 * level since the last frame. A write is never awaited by the audio path: when the last one has not
 * resolved yet, the frame is skipped. */
export class LevelMeter {
  private columns = QUIET_METER
  private loudest = 0
  private lastWrite = -Infinity
  private writing = false
  private stopped = false

  constructor(
    private readonly write: (text: string) => Promise<boolean>,
    private readonly now: () => number,
    private readonly minGapMs = 1000 / METER_PER_SECOND,
  ) {}

  get text(): string {
    return this.columns
  }

  /** One audio chunk's level. Cheap and synchronous: the audio handling never waits on it. */
  add(level: number): void {
    if (this.stopped) return
    if (level > this.loudest) this.loudest = level
    const t = this.now()
    if (this.writing || t - this.lastWrite < this.minGapMs) return
    this.columns = this.columns.slice(1) + meterGlyph(this.loudest)
    this.loudest = 0
    this.lastWrite = t
    this.writing = true
    this.write(this.columns)
      .then(ok => {
        if (!ok) this.stopped = true // the card is gone
      })
      .catch(() => (this.stopped = true))
      .finally(() => (this.writing = false))
  }

  stop(): void {
    this.stopped = true
  }
}
