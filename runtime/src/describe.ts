// A plain-language summary of an app spec for the phone page. Pure: no DOM, no SDK, so it is
// tested with node:test. The words are for someone who has never seen JSON.

import { GESTURES, type Action, type AppSpec, type ConnectorName, type Gesture, type Page } from '@appmaker/shared'

export interface PageSummary {
  id: string
  /** What each gesture does on this page, or null when the gesture does nothing. */
  gestures: Record<Gesture, string | null>
  menu: { label: string; does: string }[]
  /** Set when the page counts down by itself. */
  countdown: string | null
}

export interface SpecSummary {
  name: string
  about: string | null
  /** The page that opens first. */
  start: PageSummary
  /** Every other page, so a multi-page app is still fully described. */
  others: PageSummary[]
}

// Typed over every connector name so adding a connector without a label does not compile.
export const CONNECTOR_LABELS: Record<ConnectorName, string> = {
  'notion.append': 'Adds a note to Notion',
  'telegram.send': 'Sends a Telegram message',
  'telegram.read': 'Reads Telegram messages',
  'telegram.remind': 'Sets a Telegram reminder',
}

const lowerFirst = (s: string) => s.replace(/^./, c => c.toLowerCase())
const quote = (s: string) => `"${s}"`

/** One action as a short sentence. Names of state keys are kept: they are the app's own words. */
export function describeAction(a: Action): string {
  switch (a.do) {
    case 'set':
      return `Sets ${a.key} to ${typeof a.to === 'string' ? quote(a.to) : String(a.to)}`
    case 'add':
      return a.by < 0 ? `Takes ${-a.by} off ${a.key}` : `Adds ${a.by} to ${a.key}`
    case 'toggle':
      return `Switches ${a.key} on or off`
    case 'go':
      return `Goes to the ${quote(a.page)} page`
    case 'call': {
      const base = CONNECTOR_LABELS[a.connector]
      return a.confirm ? `${base} (asks you to confirm first)` : base
    }
    case 'ask_ai':
      return `Asks the AI ${quote(a.prompt)} and keeps the answer in ${a.into}`
    case 'push':
      return `Adds ${quote(a.value)} to the ${a.key} list`
    case 'tick':
      return `Ticks or unticks the selected item in ${a.key}`
    case 'untick_all':
      return `Unticks everything in ${a.key}`
    case 'remove':
      return a.which === 'all'
        ? `Clears the ${a.key} list`
        : a.which === 'ticked'
          ? `Removes ticked items from ${a.key}`
          : `Removes the selected item from ${a.key}`
    case 'listen':
      return `Listens to you and keeps the words in ${a.into}`
    case 'pick':
      return `Picks one of ${a.from.length} options at random and keeps it in ${a.into}`
  }
}

export const describeActions = (actions: Action[] | undefined): string | null =>
  actions?.length ? actions.map((a, i) => (i === 0 ? describeAction(a) : lowerFirst(describeAction(a)))).join(', then ') : null

function describePage(id: string, page: Page): PageSummary {
  const gestures = Object.fromEntries(GESTURES.map(g => [g, describeActions(page.on?.[g])])) as Record<Gesture, string | null>
  // A tap on a row of the list that takes the input runs the list's own onSelect, not on.tap
  // (screens/app.ts). Without this a shopping list read "Tap: Nothing" although a tap ticks an item.
  const input = page.containers[Math.max(0, page.containers.findIndex(c => c.input))]
  if (input?.type === 'list' && input.onSelect?.length) gestures.tap = describeActions(input.onSelect)
  const c = page.countdown
  return {
    id,
    gestures,
    menu: (page.menu ?? []).map(m => ({ label: m.label, does: describeActions(m.do) ?? 'Nothing' })),
    countdown: c ? `Counts down ${c.key} every second${c.then?.length ? `, then ${lowerFirst(describeActions(c.then)!)}` : ''}` : null,
  }
}

export function describeSpec(spec: AppSpec): SpecSummary {
  const ids = Object.keys(spec.pages)
  const startId = spec.pages[spec.start] ? spec.start : ids[0]!
  return {
    name: spec.name,
    about: spec.about?.trim() || null,
    start: describePage(startId, spec.pages[startId]!),
    others: ids.filter(id => id !== startId).map(id => describePage(id, spec.pages[id]!)),
  }
}
