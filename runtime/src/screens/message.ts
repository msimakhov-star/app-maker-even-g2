// Plain text screens: "busy" (something is being worked out) and a notice.

import { card, type Card, type CardSpec } from '../host/card.ts'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)

/** What a busy screen or a notice says: a plain text (drawn as the body of a card titled
 * "App Maker"), or a whole card. */
export type MessageText = string | CardSpec

const messageCard = (text: MessageText, footer?: string[]): Card =>
  card(typeof text === 'string' ? { title: 'App Maker', body: [{ text }], footer } : { ...text, footer: text.footer ?? footer })

/** Something is being worked out. Only a double tap does anything: it gives up and goes home.
 * The gesture line is always this screen's own, so it says what on() does. */
export function busyScreen(host: Host, text: string | Omit<CardSpec, 'footer'>): Screen {
  const drawn = messageCard(typeof text === 'string' ? text : { ...text, footer: undefined }, ['double-tap: stop'])
  return {
    kind: 'busy',
    view: () => drawn,
    on(input) {
      if (input.kind === 'double') goHome(host)
    },
  }
}

/** A message. Tap runs `onTap` (else home), double tap runs `onBack` (else home). A card's
 * `footer` must say what those do; a plain text gets "tap: home". */
export function noticeScreen(host: Host, text: MessageText, onTap?: () => void, onBack?: () => void): Screen {
  const drawn = messageCard(text, typeof text === 'string' && !onTap ? ['tap: home'] : undefined)
  return {
    kind: 'notice',
    view: () => drawn,
    on(input) {
      if (input.kind === 'double') return onBack ? onBack() : goHome(host)
      if (input.kind !== 'tap') return
      return onTap ? onTap() : goHome(host)
    },
  }
}
