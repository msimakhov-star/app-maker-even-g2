// The link between the glasses and the phone page. The page shows the saved apps, a summary of the
// open app and a box to change it; this module tells it what the glasses show (`sync`) and carries
// out what it asks (`handlers`). It does not import the page: main.ts hands `port` and takes the
// handlers, and the two shapes below match the ones the page declares.

import type { AppSpec } from '@appmaker/shared'
import { goHome, type Host } from './context.ts'
import { openRequest, openSaved } from './requests.ts'
import type { Screen } from './screen.ts'
import type { AppScreen } from '../screens/app.ts'
import { mineScreen } from '../screens/mine.ts'
import type { QuestionScreen } from '../screens/question.ts'

/** What the page asks the host to do. */
export interface PhoneHandlers {
  /** Returns an error text, or null when renamed. */
  rename(id: string, name: string): string | null
  remove(id: string): void
  open(id: string): void
  change(text: string): Promise<void>
  answer(option: string): Promise<void>
}

/** What the page shows. */
export interface PhoneViewData {
  apps: { id: string; name: string; open: boolean }[]
  app: { spec: AppSpec } | null
  /** False while the glasses are busy (recording, building, confirming). */
  canChange: boolean
  /** True while the glasses are making or changing an app. */
  working: boolean
}

export interface PhonePort {
  publish(view: PhoneViewData): void
}

const isApp = (s: Screen): s is AppScreen => s.kind === 'app'
const isQuestion = (s: Screen): s is QuestionScreen => s.kind === 'question'

/** Screens on which the wearer can still be said to be "in" the app, so the page may change it. */
const IDLE_ON_APP = ['app', 'notice', 'question']
/** Screens from which the page may open a saved app. */
const CAN_OPEN_FROM = ['app', 'home', 'examples', 'mine']

/** Builds the page's handlers and a `sync()` that republishes the view. Call `sync` after every draw. */
export function phoneLink(host: Host, port: PhonePort): { handlers: PhoneHandlers; sync(): void } {
  /** The app the page shows: the app screen in the stack, if any. A confirm, a recording, "Changing...",
   * a notice or a question over an app leaves it in the stack; home and the lists have none. */
  const phoneApp = () => host.nav.find(isApp)
  const topKind = () => host.nav.top.kind ?? ''

  function sync() {
    const app = phoneApp()
    port.publish({
      apps: host.apps.recent().map(a => ({ id: a.id, name: a.spec.name, open: app?.savedId === a.id })),
      app: app ? { spec: app.session.spec } : null,
      canChange: !!app && IDLE_ON_APP.includes(topKind()),
      working: topKind() === 'busy',
    })
  }

  /** After the saved list changed from the page: the glasses' My apps list must not show old rows. */
  function appsChanged() {
    if (topKind() === 'mine') {
      if (host.apps.list().length) host.nav.replace(mineScreen(host))
      else goHome(host)
    } else host.nav.redraw()
  }

  const handlers: PhoneHandlers = {
    rename(id, name) {
      const renamed = host.apps.rename(id, name)
      if (!renamed) return 'Type a name first.'
      const app = phoneApp()
      if (app?.savedId === id) app.session.spec = renamed.spec
      host.status(`Renamed to "${renamed.spec.name}"`)
      appsChanged()
      return null
    },
    remove(id) {
      const gone = host.apps.find(id)
      const app = phoneApp()
      host.apps.remove(id)
      host.status(`Deleted "${gone?.spec.name ?? 'app'}"`)
      if (app?.savedId === id) {
        // Leaving must not write the deleted app back.
        app.retire()
        return goHome(host)
      }
      appsChanged()
    },
    open(id) {
      // The glasses are asking, recording or confirming: say why nothing happened.
      if (!CAN_OPEN_FROM.includes(topKind())) return host.status('Finish what the glasses show first, then open it.', true)
      // Already open: nothing to do (the page does not offer it). Leaving another open app saves its state.
      if (phoneApp()?.savedId === id) return
      openSaved(host, id)
    },
    // The same path as "Change by voice": openRequest passes the open spec to the server.
    change: async text => {
      const app = phoneApp()
      if (app) await openRequest(host, text, { change: app })
    },
    answer: async option => {
      const top = host.nav.top
      if (isQuestion(top)) await top.answer(option)
    },
  }

  return { handlers, sync }
}
