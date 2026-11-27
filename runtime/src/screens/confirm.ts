// A yes/no question over an app. Tap is yes; a swipe or a double tap is no.
// It is pushed on top of the app and popped with the answer, so the same app screen comes back.

import { type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { card } from '../host/card.ts'

/** A tap this soon after the question appears may have been meant for the row underneath (a double tap), not for the question. */
export const CONFIRM_GRACE_MS = 500

export function confirmScreen(host: Host, question: string, answer: (yes: boolean) => void): Screen {
  const drawn = card({ title: 'Confirm', body: [{ text: question }], footer: ['tap: yes', 'swipe or double-tap: no'] })
  let shownAt = 0
  let answered = false
  // Answer before popping, so the leave(true) that pop() causes finds it answered.
  const settle = (yes: boolean) => {
    if (answered) return
    answered = true
    answer(yes)
  }
  const self: Screen = {
    kind: 'confirm',
    view: () => drawn,
    enter() {
      shownAt = host.clock.now()
    },
    // Removed unanswered (the wearer went home, another screen replaced it): the app must not wait forever.
    leave(removed) {
      if (removed) settle(false)
    },
    on(input) {
      if (input.kind !== 'tap' && input.kind !== 'double' && input.kind !== 'swipe_up' && input.kind !== 'swipe_down') return
      if (input.kind === 'tap' && host.clock.now() - shownAt < CONFIRM_GRACE_MS) return
      settle(input.kind === 'tap')
      host.nav.pop()
    },
  }
  return self
}
