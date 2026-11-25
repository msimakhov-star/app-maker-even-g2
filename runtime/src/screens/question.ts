// A question from the server: the question on top, the options as the input list below.

import type { Page } from '@appmaker/shared'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { openRequest } from '../host/requests.ts'
import type { AppScreen } from './app.ts'
import { clip } from './message.ts'

const questionPage = (question: string, options: string[]): Page => ({
  containers: [
    { id: 'question', type: 'text', text: clip(question, 120), x: 0, y: 0, w: 576, h: 96 },
    { id: 'options', type: 'list', items: options.map(o => clip(o, 64)), input: true, x: 0, y: 96, w: 576, h: 192 },
  ],
})

/** `change` is set when the question came while changing an app: the answer call passes the app
 * again, and a double tap goes back to that same app. */
export function questionScreen(
  host: Host,
  request: string,
  question: string,
  options: string[],
  extra: { change?: AppScreen; unsaved?: boolean },
): Screen {
  const page = questionPage(question, options)
  return {
    view: () => ({ page }),
    on(input) {
      if (input.kind === 'double') return extra.change ? host.nav.popTo(extra.change) : goHome(host)
      if (input.kind !== 'tap') return
      const answer = options[input.list?.index ?? 0] ?? options[0]!
      void openRequest(host, request, { answer, change: extra.change, unsaved: extra.unsaved })
    },
  }
}
