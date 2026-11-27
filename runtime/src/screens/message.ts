// Plain text screens: "busy" (something is being worked out) and a notice.

import { animate, ANIMATE_DOTS, DOTS_MS, dotsFrame, type Animation } from '../host/animate.ts'
import { card, type Card, type CardSpec } from '../host/card.ts'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)

/** What a busy screen or a notice says: a plain text (drawn as the body of a card titled
 * "App Maker"), or a whole card. */
export type MessageText = string | CardSpec

const messageCard = (text: MessageText, footer?: string[]): Card =>
  card(typeof text === 'string' ? { title: 'App Maker', body: [{ text }], footer } : { ...text, footer: text.footer ?? footer })

/** The busy card. With `dots` the title has no ending (the dots are drawn after it), else "...". */
export const busyCard = (text: string | Omit<CardSpec, 'footer'>, dots: boolean): Card =>
  typeof text === 'string'
    ? messageCard(text, ['double-tap: stop'])
    : messageCard({ ...text, title: dots ? text.title : `${text.title}...`, footer: undefined }, ['double-tap: stop'])

/** Something is being worked out. Only a double tap does anything: it gives up and goes home.
 * The gesture line is always this screen's own, so it says what on() does.
 * A card's title is given without an ending: it gets cycling dots while the screen is up
 * (ANIMATE_DOTS), else a static "...". A plain text never moves. */
export function busyScreen(host: Host, text: string | Omit<CardSpec, 'footer'>): Screen {
  const dots = typeof text !== 'string' && ANIMATE_DOTS
  const drawn = busyCard(text, ANIMATE_DOTS)
  let moving: Animation | undefined
  const still = () => {
    moving?.stop()
    moving = undefined
  }
  const self: Screen = {
    kind: 'busy',
    view: () => drawn,
    enter() {
      if (!dots || moving || typeof text === 'string') return
      const title = text.title
      moving = animate(dotsFrame, DOTS_MS, frame => (host.nav.isTop(self) ? host.frame(drawn.page, 'title', title + frame) : Promise.resolve(false)))
    },
    leave: still,
    on(input) {
      // Only the double tap does anything here, so only it stops the dots. A stray tap or swipe
      // must not: the title would stay at "Making your app ·" and the screen would look frozen.
      if (input.kind !== 'double') return
      still()
      goHome(host)
    },
  }
  return self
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
