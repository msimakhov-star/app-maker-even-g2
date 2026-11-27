// "HEARD <words>" shown for a moment after an app's listen action, so a misheard short phrase
// ("Oatmild" for "oat milk") can be said again before it lands in the app. Pushed on top of the
// app screen and popped when it decides, like confirm.ts, so the app and its state are never lost.

import type { Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { card } from '../host/card.ts'
import { clip } from './message.ts'

/** Keep it as heard, say it again, or the wearer left meanwhile. */
export type HeardChoice = 'keep' | 'again' | 'gone'

export const HEARD_MS = 2000
/** Phrases up to this many words are shown for checking; longer ones (a dictated note) are used at once. */
export const SHORT_WORDS = 3
/** How many times a short phrase may be said again before the last result is kept as heard. */
export const MAX_RETRIES = 2

/** Speech to text ends a short phrase with a full stop ("Oat milk."), which looks wrong as a list item. */
export const tidyHeard = (text: string): string => text.trim().replace(/[.!?]+$/, '').trim()

export const wordCount = (text: string): number => tidyHeard(text).split(/\s+/).filter(Boolean).length

/** Short phrases are the ones where one wrong word ruins the whole thing, and where a check costs nothing. */
export const isShortPhrase = (text: string): boolean => {
  const n = wordCount(text)
  return n >= 1 && n <= SHORT_WORDS
}

export function heardScreen(host: Host, words: string, decide: (choice: HeardChoice) => void): Screen {
  let timer: { cancel(): void } | undefined
  let decided = false
  // Forget the timer before cancelling: cancel() resolves the wait, and that must not count as a timeout.
  const stopTimer = () => {
    const t = timer
    timer = undefined
    t?.cancel()
  }
  const finish = (choice: HeardChoice) => {
    if (decided) return
    decided = true
    stopTimer()
    decide(choice)
  }
  const drawn = card({ title: 'Heard', body: [{ text: clip(words, 40) }], footer: ['tap: keep', 'double-tap: say again'] })
  const self: Screen = {
    kind: 'heard',
    view: () => drawn,
    enter() {
      if (timer || decided) return
      const wait = host.clock.wait(HEARD_MS)
      timer = wait
      void wait.done.then(() => {
        if (timer !== wait) return
        // No input: it is kept, so most people never do anything.
        // Decide before popping, so the leave(true) that pop() causes finds it decided.
        finish('keep')
        if (host.nav.isTop(self)) host.nav.pop()
      })
    },
    leave(removed) {
      stopTimer()
      // Removed without a choice (the wearer went home): nothing goes back to the app.
      if (removed) finish('gone')
    },
    on(input) {
      if (input.kind !== 'tap' && input.kind !== 'double') return
      // Decide first, so the leave(true) that pop() causes finds it decided.
      finish(input.kind === 'tap' ? 'keep' : 'again')
      host.nav.pop()
    },
  }
  return self
}
