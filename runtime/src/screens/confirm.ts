// A yes/no question over an app. Tap is yes; a swipe or a double tap is no.
// It is pushed on top of the app and popped with the answer, so the same app screen comes back.

import { type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { card } from '../host/card.ts'

export function confirmScreen(host: Host, question: string, answer: (yes: boolean) => void): Screen {
  const drawn = card({ title: 'Confirm', body: [{ text: question }], footer: ['tap: yes', 'swipe or double-tap: no'] })
  const self: Screen = {
    kind: 'confirm',
    view: () => drawn,
    on(input) {
      if (input.kind !== 'tap' && input.kind !== 'double' && input.kind !== 'swipe_up' && input.kind !== 'swipe_down') return
      host.nav.pop()
      answer(input.kind === 'tap')
    },
  }
  return self
}
