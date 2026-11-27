// A question from the server: the question on top, the options as the input list below.

import { card } from '../host/card.ts'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { openRequest } from '../host/requests.ts'
import type { AppScreen } from './app.ts'
import { clip } from './message.ts'

// The question takes three lines under the title, the options the rest of the body.
const questionCard = (question: string, options: string[]) =>
  card({
    title: 'One question',
    body: [
      { text: clip(question, 120), at: 1, lines: 3, id: 'question' },
      { list: options.map(o => clip(o, 64)), gap: 0, id: 'options' },
    ],
    footer: ['tap: pick', 'double-tap: back'],
  })

export interface QuestionScreen extends Screen {
  /** Answers the question with one of its options (the list tap does this, and so does the phone page). */
  answer(option: string): Promise<void>
}

/** `change` is set when the question came while changing an app: the answer call passes the app
 * again, and a double tap goes back to that same app. */
export function questionScreen(
  host: Host,
  request: string,
  question: string,
  options: string[],
  extra: { change?: AppScreen; unsaved?: boolean },
): QuestionScreen {
  const drawn = questionCard(question, options)
  const self: QuestionScreen = {
    kind: 'question',
    view: () => drawn,
    answer: option => openRequest(host, request, { answer: option, change: extra.change, unsaved: extra.unsaved }),
    on(input) {
      if (input.kind === 'double') return extra.change ? host.nav.popTo(extra.change) : goHome(host)
      if (input.kind !== 'tap') return
      void self.answer(options[input.list?.index ?? 0] ?? options[0]!)
    },
  }
  return self
}
