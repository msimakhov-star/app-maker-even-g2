// A yes/no question over an app. Tap is yes; a swipe or a double tap is no.
// It is pushed on top of the app and popped with the answer, so the same app screen comes back.

import { type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { messagePage } from './message.ts'

export function confirmScreen(host: Host, question: string, answer: (yes: boolean) => void): Screen {
  const self: Screen = {
    kind: 'confirm',
    view: () => ({ page: messagePage(`${question}\n\nTap: yes    Swipe: cancel`) }),
    on(input) {
      if (input.kind !== 'tap' && input.kind !== 'double' && input.kind !== 'swipe_up' && input.kind !== 'swipe_down') return
      host.nav.pop()
      answer(input.kind === 'tap')
    },
  }
  return self
}
