// Plain text screens: "busy" (something is being worked out) and a notice.

import type { Page } from '@appmaker/shared'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)

export const messagePage = (text: string): Page => ({ containers: [{ id: 'msg', type: 'text', text, input: true }] })

/** Something is being worked out. Only a double tap does anything: it gives up and goes home. */
export function busyScreen(host: Host, text: string): Screen {
  return {
    kind: 'busy',
    view: () => ({ page: messagePage(text) }),
    on(input) {
      if (input.kind === 'double') goHome(host)
    },
  }
}

/** A message. Tap runs `onTap` (else home), double tap runs `onBack` (else home). */
export function noticeScreen(host: Host, text: string, onTap?: () => void, onBack?: () => void): Screen {
  return {
    kind: 'notice',
    view: () => ({ page: messagePage(text) }),
    on(input) {
      if (input.kind === 'double') return onBack ? onBack() : goHome(host)
      if (input.kind !== 'tap') return
      return onTap ? onTap() : goHome(host)
    },
  }
}
