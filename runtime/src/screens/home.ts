// Home. It is a text page on purpose. Seen in the simulator: a long press on a LIST first
// fires a click on the selected row, so a list here would open an app instead of listening.

import { card, cached, TONE } from '../host/card.ts'
import type { Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { createByVoice } from '../host/requests.ts'
import { examplesScreen } from './examples.ts'
import { mineScreen } from './mine.ts'

/** Home as a card. Text only, and the title is the one input container (D15). */
export const homeCard = (saved: number) =>
  card({
    title: 'App Maker',
    status: saved ? `${saved} app${saved === 1 ? '' : 's'}` : undefined,
    body: [
      { text: 'Hold and say the app you want.' },
      // First-time wearers do not know what to ask for, so home shows two requests that work.
      { text: 'For example:\n· "a 30 second rest timer"\n· "a shopping list I can tick off"', tone: TONE.dim },
    ],
    footer: ['hold: talk', saved ? 'tap: my apps' : 'tap: example apps', 'double-tap: exit'],
  })

export function homeScreen(host: Host): Screen {
  const draw = cached(homeCard)
  return {
    kind: 'home',
    view: () => draw(host.apps.list().length),
    on(input) {
      switch (input.kind) {
        case 'tap':
          return host.nav.reset(host.apps.list().length ? mineScreen(host) : examplesScreen(host))
        case 'long_press':
          // On home there is no contextual menu, so the long press is ours.
          return void createByVoice(host)
        case 'double':
          return host.exitDialog() // system exit dialog, required by review
      }
    },
  }
}
