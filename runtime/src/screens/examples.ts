// The example apps: each row asks the server for an app, which is tried out and not kept.

import type { Page } from '@appmaker/shared'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { LIST_WIDTH } from '../render.ts'
import { openRequest } from '../host/requests.ts'

export const DEMO_REQUESTS = [
  'Count my push-ups',
  'Shopping list by voice',
  '30 second rest timer',
  'Flip a coin',
  "Tell my group I'm late",
  'Carbonara step by step',
]

const page: Page = {
  containers: [
    { id: 'title', type: 'text', text: 'EXAMPLE APPS', x: 0, y: 0, w: 576, h: 48 },
    { id: 'requests', type: 'list', items: DEMO_REQUESTS, input: true, x: 0, y: 48, w: LIST_WIDTH, h: 240 },
  ],
}

export function examplesScreen(host: Host): Screen {
  return {
    kind: 'examples',
    view: () => ({ page }),
    on(input) {
      if (input.kind === 'double') return goHome(host)
      if (input.kind !== 'tap') return
      const index = input.list?.index ?? 0
      void openRequest(host, DEMO_REQUESTS[index] ?? DEMO_REQUESTS[0]!, { unsaved: true })
    },
  }
}
