// Pushed while the microphone is open. It owns the recorder, the 250 ms limit check and the
// microphone itself: it opens it when it appears and always closes it when it goes away
// (also when the app exits in the middle of a recording).

import type { Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { Recording, type EndReason } from '../voice.ts'
import { messagePage } from './message.ts'

export interface RecordingScreen extends Screen {
  rec: Recording
  /** The microphone has been asked to open (rejects when it cannot). */
  started: Promise<unknown>
  /** Resolves with why the recording ended. */
  ended: Promise<EndReason>
  /** Closes the microphone and the timer. Safe to call more than once. */
  stop(): Promise<void>
}

export function recordingScreen(host: Host, prompt: string, holdToTalk: boolean): RecordingScreen {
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

  const self: RecordingScreen = {
    kind: 'recording',
    rec,
    ended,
    get started() {
      return started
    },
    view: () => ({ page: messagePage(live ? prompt : 'One moment...') }),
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
      stopping ??= (async () => {
        if (timer) clearInterval(timer)
        timer = undefined
        await host.mic.stop()
      })()
      return stopping
    },
    on(input) {
      switch (input.kind) {
        case 'audio':
          if (!live) {
            live = true
            if (host.nav.isTop(self)) host.nav.redraw()
          }
          rec.add(input.pcm)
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
