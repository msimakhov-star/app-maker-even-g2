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
