// My apps: the saved apps (most recent first) and a last row for the examples.

import { card } from '../host/card.ts'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { openSaved } from '../host/requests.ts'
import type { SavedApp } from '../store.ts'
import { examplesScreen } from './examples.ts'
import { clip } from './message.ts'

const EXAMPLES_ROW = 'Example apps'

const myAppsCard = (list: SavedApp[]) =>
  card({
    title: 'My apps',
    body: [{ list: [...list.map(a => clip(a.spec.name, 64)), EXAMPLES_ROW], at: 1, id: 'mine' }],
    footer: ['tap: open', 'double-tap: home'],
  })

export function mineScreen(host: Host): Screen {
  // The list as it was when the screen opened: row numbers must keep meaning the same app.
  const list = host.apps.recent()
  const drawn = myAppsCard(list)
  return {
    kind: 'mine',
    view: () => drawn,
    on(input) {
      if (input.kind === 'double') return goHome(host)
      if (input.kind !== 'tap') return
      const picked = list[input.list?.index ?? 0]
      if (picked) return openSaved(host, picked.id)
      host.nav.reset(examplesScreen(host)) // the last row
    },
  }
}
