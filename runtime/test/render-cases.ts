// The renders the "big numbers off" check compares: every example page, at its start state and
// with its numbers changed, with and without the host menu.
import { EXAMPLES, validateSpec, type AppSpec, type Page, type StateValue } from '@appmaker/shared'

export interface RenderCase {
  name: string
  page: Page
  state: Record<string, StateValue>
  hostMenu: string[]
}

export function renderCases(): RenderCase[] {
  const out: RenderCase[] = []
  for (const [app, raw] of Object.entries(EXAMPLES)) {
    const r = validateSpec(raw)
    if (!r.ok) throw new Error(r.errors.join('\n'))
    const spec = r.spec as AppSpec
    const bumped = Object.fromEntries(Object.entries(spec.state).map(([k, v]) => [k, typeof v === 'number' ? v + 24 : v]))
    for (const [pageId, page] of Object.entries(spec.pages)) {
      for (const [label, state] of [['start', spec.state], ['bumped', bumped]] as const) {
        for (const hostMenu of [[], ['Keep this app', 'Change by voice']]) {
          out.push({ name: `${app}/${pageId}/${label}/${hostMenu.length ? 'menu' : 'nomenu'}`, page, state: { ...state }, hostMenu })
        }
      }
    }
  }
  return out
}
