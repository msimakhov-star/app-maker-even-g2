// Pushed while the microphone is open. It owns the recorder, the 250 ms limit check and the
// microphone itself: it opens it when it appears and always closes it when it goes away
// (also when the app exits in the middle of a recording).

import type { Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { Recording, type EndReason } from '../voice.ts'
import { LEVEL_METER, LevelMeter, QUIET_METER } from '../host/animate.ts'
import { card, TONE } from '../host/card.ts'

export interface RecordingScreen extends Screen {
  rec: Recording
  /** The microphone has been asked to open (rejects when it cannot). */
  started: Promise<unknown>
  /** Resolves with why the recording ended. */
  ended: Promise<EndReason>
  /** Closes the microphone and the timer. Safe to call more than once. */
  stop(): Promise<void>
}

/** `prompt` is what to say ("Say the app you want."). The gesture line follows `holdToTalk`. */
export function recordingScreen(host: Host, prompt: string, holdToTalk: boolean, withMeter: boolean = LEVEL_METER): RecordingScreen {
  const footer = holdToTalk ? ['release: done'] : ['tap: done', 'double-tap: cancel']
  // Nothing tells the wearer to speak before the microphone is open.
  const waiting = card({ title: 'One moment...', body: [], footer })
  // A made app's listen without a hint gets the engine's default, "Listening...": said once, as the title.
  // Line 3: a level meter, so the wearer sees the microphone hears them (LEVEL_METER turns it off).
  const meterLine = withMeter ? [{ text: QUIET_METER, at: 3, lines: 1, id: 'meter', tone: TONE.dim }] : []
  const listening = card({ title: 'Listening...', body: [...(prompt === 'Listening...' ? [] : [{ text: prompt, lines: 1 }]), ...meterLine], footer })
  const rec = new Recording(() => host.now())
  let end!: (why: EndReason) => void
  const ended = new Promise<EndReason>(resolve => (end = resolve))
  const checkStop = () => {
    const reason = rec.shouldStop(!holdToTalk)
    if (reason) end(reason)
  }
  // The microphone takes a moment to open (about a second in the simulator). Words spoken
  // before that are lost, so the cue to speak is drawn only when the first audio arrives.
  let live = false
  let timer: ReturnType<typeof setInterval> | undefined
  let stopping: Promise<void> | undefined
  let started: Promise<unknown> = Promise.resolve()
  // Frames go only to this card while it is on top; Host.frame drops them once it is not shown.
  const meter = new LevelMeter(
    text => (host.nav.isTop(self) ? host.frame(listening.page, 'meter', text) : Promise.resolve(false)),
    () => host.now(),
  )

  const self: RecordingScreen = {
    kind: 'recording',
    rec,
    ended,
    get started() {
      return started
    },
    view: () => (live ? listening : waiting),
    enter() {
      if (stopping || timer) return
      // Chunks may stop coming (a dead mic), so the clock also checks the limits.
      timer = setInterval(checkStop, 250)
      started = host.mic.start()
    },
    leave() {
      // hear() awaits stop() itself and sees a failure there; leaving only has to try.
      self.stop().catch(() => {})
    },
    stop() {
      meter.stop()
      stopping ??= (async () => {
        if (timer) clearInterval(timer)
        timer = undefined
        await host.mic.stop()
      })()
      return stopping
    },
    on(input) {
      // Any gesture stops the meter at once, so a frame never competes with what it leads to.
      if (input.kind !== 'audio') meter.stop()
      switch (input.kind) {
        case 'audio':
          if (!live) {
            live = true
            if (host.nav.isTop(self)) host.nav.redraw()
          }
          rec.add(input.pcm)
          if (withMeter) meter.add(rec.lastLevel)
          return checkStop()
        // The recording owns the glasses until it ends: every other gesture is ignored.
        case 'long_release':
          if (holdToTalk) end('release')
          return
        case 'tap':
          return end('tap')
        case 'double':
          return end('cancel')
      }
    },
  }
  return self
}
