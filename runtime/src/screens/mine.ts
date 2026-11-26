// My apps: the saved apps (most recent first) and a last row for the examples.

import type { Page } from '@appmaker/shared'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { LIST_WIDTH } from '../render.ts'
import { openSaved } from '../host/requests.ts'
import type { SavedApp } from '../store.ts'
import { examplesScreen } from './examples.ts'
import { clip } from './message.ts'

const EXAMPLES_ROW = 'Example apps'

const myAppsPage = (list: SavedApp[]): Page => ({
  containers: [
    { id: 'title', type: 'text', text: 'MY APPS', x: 0, y: 0, w: 576, h: 48 },
    {
      id: 'mine',
      type: 'list',
      items: [...list.map(a => clip(a.spec.name, 64)), EXAMPLES_ROW],
      input: true,
      x: 0,
      y: 48,
      w: LIST_WIDTH,
      h: 240,
    },
  ],
})

export function mineScreen(host: Host): Screen {
  // The list as it was when the screen opened: row numbers must keep meaning the same app.
  const list = host.apps.recent()
  const page = myAppsPage(list)
  return {
    kind: 'mine',
    view: () => ({ page }),
    on(input) {
      if (input.kind === 'double') return goHome(host)
      if (input.kind !== 'tap') return
      const picked = list[input.list?.index ?? 0]
      if (picked) return openSaved(host, picked.id)
      host.nav.reset(examplesScreen(host)) // the last row
    },
  }
}
