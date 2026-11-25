// Home. It is a text page on purpose. Seen in the simulator: a long press on a LIST first
// fires a click on the selected row, so a list here would open an app instead of listening.

import type { Page } from '@appmaker/shared'
import type { Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { createByVoice } from '../host/requests.ts'
import { examplesScreen } from './examples.ts'
import { mineScreen } from './mine.ts'

const homePage = (saved: number): Page => ({
  containers: [
    { id: 'title', type: 'text', text: 'APP MAKER', x: 0, y: 0, w: 576, h: 60 },
    {
      id: 'how',
      type: 'text',
      // First-time wearers do not know what to ask for, so home shows two requests that work.
      text: `Hold and say the app you want.\nFor example: "a 30 second rest timer"\nor "a shopping list I can tick off"\n\n${saved ? `Tap: my apps (${saved})` : 'Tap: example apps'}`,
      input: true,
      x: 0,
      y: 60,
      w: 576,
      h: 228,
    },
  ],
})

export function homeScreen(host: Host): Screen {
  return {
    kind: 'home',
    view: () => ({ page: homePage(host.apps.list().length) }),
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
