// The example apps: each row asks the server for an app, which is tried out and not kept.

import { card } from '../host/card.ts'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { openRequest } from '../host/requests.ts'

export const DEMO_REQUESTS = [
  'Count my push-ups',
  'Shopping list by voice',
  '30 second rest timer',
  'Flip a coin',
  "Tell my group I'm late",
  'Carbonara step by step',
]

// The list starts right under the title, as in the probe, so more rows fit.
const drawn = card({
  title: 'Example apps',
  body: [{ list: DEMO_REQUESTS, at: 1, id: 'requests' }],
  footer: ['tap: try it', 'double-tap: home'],
})

export function examplesScreen(host: Host): Screen {
  return {
    kind: 'examples',
    view: () => drawn,
    on(input) {
      if (input.kind === 'double') return goHome(host)
      if (input.kind !== 'tap') return
      const index = input.list?.index ?? 0
      void openRequest(host, DEMO_REQUESTS[index] ?? DEMO_REQUESTS[0]!, { unsaved: true })
    },
  }
}
