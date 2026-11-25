// Finds specs that pass validateSpec but promise things on screen that do not
// work ("Tap: start" where a tap does nothing). A finding costs a second model
// call, so every rule here is deliberately narrow: when in doubt, report nothing.
// Messages are written for the model: name the page, say what is untrue, give
// the two ways out.

import { refsIn, type Action, type AppSpec, type Page } from '@appmaker/shared'

export interface LintFinding {
  path: string
  message: string
}

// ---- helpers --------------------------------------------------------------------

/** Every action of a page, wherever it sits. */
function pageActions(page: Page): Action[] {
  return [
    ...Object.values(page.on ?? {}).flat(),
    ...(page.menu ?? []).flatMap(m => m.do),
    ...page.containers.flatMap(c => (c.type === 'list' ? (c.onSelect ?? []) : [])),
    ...(page.countdown?.then ?? []),
  ]
}

const allActions = (spec: AppSpec): Action[] => Object.values(spec.pages).flatMap(pageActions)

/** What the wearer reads on a page. A text container may show a state key, and then the key's
 * starting value counts too ("Tap: tell the group" often lives in state). Static list items are
 * content, not labels, so they are left out. */
function visibleStrings(spec: AppSpec, page: Page): string[] {
  const out: string[] = []
  for (const c of page.containers) {
    if (c.type === 'text') {
      out.push(c.text)
      for (const r of refsIn(c.text)) {
        const v = spec.state[r.key]
        if (typeof v === 'string') out.push(v)
      }
    } else if (c.itemsFrom && c.empty) out.push(c.empty)
  }
  return out
}

/** Every template string in the spec, for the rules that look for a reference. */
function templates(spec: AppSpec): string[] {
  const out: string[] = []
  const fromAction = (a: Action) => {
    if (a.do === 'set' && typeof a.to === 'string') out.push(a.to)
    else if (a.do === 'push') out.push(a.value)
    else if (a.do === 'call') out.push(...Object.values(a.args ?? {}))
    else if (a.do === 'ask_ai') out.push(a.prompt)
    else if (a.do === 'listen' && a.hint) out.push(a.hint)
  }
  for (const page of Object.values(spec.pages)) {
    for (const c of page.containers) {
      if (c.type === 'text') out.push(c.text)
      else {
        out.push(...(c.items ?? []))
        if (c.empty) out.push(c.empty)
      }
    }
    for (const m of page.menu ?? []) out.push(m.label)
    pageActions(page).forEach(fromAction)
  }
  return out
}

/** Keys that something reads. Anything that could plausibly read a key counts, because a missed
 * read would be a false finding. */
function usedKeys(spec: AppSpec): Set<string> {
  const used = new Set(templates(spec).flatMap(t => refsIn(t).map(r => r.key)))
  for (const page of Object.values(spec.pages))
    for (const c of page.containers) if (c.type === 'list' && c.itemsFrom) used.add(c.itemsFrom)
  return used
}

const sentences = (text: string) => text.split(/[.!?\n]+/)

// ---- rules ----------------------------------------------------------------------

const TAP = /(?<!double[\s-])\btap\b/i

function tapFinding(spec: AppSpec, id: string, page: Page): LintFinding[] {
  const claims = visibleStrings(spec, page).some(s => sentences(s).some(x => TAP.test(x) && !/long press|\bhold/i.test(x)))
  if (!claims) return []
  if (page.on?.tap?.length) return []
  const input = page.containers.find(c => c.input) ?? page.containers[0]
  if (input?.type === 'list' && input.onSelect?.length) return []
  return [
    {
      path: `pages.${id}`,
      message: `Page "${id}" tells the wearer to tap, but a tap does nothing there. Either add an on.tap action to the page (or an onSelect on its list), or change the text so it does not mention tapping.`,
    },
  ]
}

function swipeFindings(spec: AppSpec, id: string, page: Page): LintFinding[] {
  const text = visibleStrings(spec, page).join('\n')
  return (['up', 'down'] as const)
    .filter(d => new RegExp(`\\bswipe ${d}\\s*:`, 'i').test(text) && !page.on?.[`swipe_${d}`]?.length)
    .map(d => ({
      path: `pages.${id}.on.swipe_${d}`,
      message: `Page "${id}" has a label "Swipe ${d}:" but nothing happens on a swipe ${d}. Either add an on.swipe_${d} action, or remove that label.`,
    }))
}

// "The menu, please" is a restaurant phrase, not a promise. Only count "menu" where the text points
// the wearer at it: a label ("Menu: add"), "open/use/in the menu", or a sentence about pressing or tapping.
const MENU_PROMISE = /\bmenu\s*:|\b(open|use|in|from|via)\s+(the\s+)?menu\b/i
const MENU_GESTURE = /\bmenu\b.*\b(press|tap)\b|\b(press|tap)\b.*\bmenu\b/i

function menuFinding(spec: AppSpec, id: string, page: Page): LintFinding[] {
  const promised = visibleStrings(spec, page).some(s => sentences(s).some(x => MENU_PROMISE.test(x) || MENU_GESTURE.test(x)))
  if (page.menu?.length || !promised) return []
  return [
    {
      path: `pages.${id}.menu`,
      message: `Page "${id}" mentions a menu, but the page has no menu. Either add a menu with the items the text promises, or remove the word "menu" from the text.`,
    },
  ]
}

function tickFindings(id: string, page: Page): LintFinding[] {
  const out: LintFinding[] = []
  for (const c of page.containers) {
    if (c.type === 'list' && c.ticks && !c.onSelect?.some(a => a.do === 'tick'))
      out.push({
        path: `pages.${id}.containers.${c.id}`,
        message: `List "${c.id}" on page "${id}" draws tick boxes, but selecting an item cannot tick it. Either put a { "do": "tick", "key": "<the itemsFrom key>" } action in its onSelect, or remove "ticks".`,
      })
  }
  return out
}

const HAND_BOXES = /\[[xX ]\]/

function handBoxFindings(id: string, page: Page): LintFinding[] {
  const out: LintFinding[] = []
  for (const c of page.containers) {
    const mine = c.type === 'text' ? [c.text] : (c.items ?? [])
    if (mine.some(s => HAND_BOXES.test(s)))
      out.push({
        path: `pages.${id}.containers.${c.id}`,
        message: `Container "${c.id}" on page "${id}" draws tick boxes by hand with [ ] or [x] in fixed text, and they can never change. Use a list state key with a list container that has itemsFrom and "ticks": true, and tick in its onSelect, or remove the boxes.`,
      })
  }
  return out
}

function countdownFindings(spec: AppSpec, id: string, page: Page, actions: Action[]): LintFinding[] {
  const key = page.countdown?.key
  if (!key) return []
  const start = spec.state[key]
  if (typeof start !== 'number' || start > 0) return []
  const starts = actions.some(a => (a.do === 'set' && a.key === key && typeof a.to === 'number' && a.to > 0) || (a.do === 'add' && a.key === key && a.by > 0))
  if (starts) return []
  return [
    {
      path: `pages.${id}.countdown`,
      message: `The countdown on page "${id}" counts down "${key}", which starts at ${start} and nothing ever sets it above 0, so it never runs. Either start "${key}" above 0 in state, or add an action (for example on tap) that sets "${key}" to a number of seconds.`,
    },
  ]
}

function clockFindings(spec: AppSpec): LintFinding[] {
  const counted = new Set(Object.values(spec.pages).flatMap(p => (p.countdown ? [p.countdown.key] : [])))
  const shown = new Set(templates(spec).flatMap(t => refsIn(t).filter(r => r.format === 'mmss').map(r => r.key)))
  return [...shown]
    .filter(k => !counted.has(k))
    .map(k => ({
      path: `state.${k}`,
      message: `A text shows "{${k}:mmss}" like a clock, but no page has a countdown on "${k}", so the time never changes. Either add a countdown with "key": "${k}" to the page that shows it, or show a plain value instead of a clock.`,
    }))
}

function unreachableFindings(spec: AppSpec): LintFinding[] {
  const seen = new Set<string>()
  const todo = [spec.start]
  while (todo.length) {
    const id = todo.pop()!
    const page = spec.pages[id]
    if (!page || seen.has(id)) continue
    seen.add(id)
    for (const a of pageActions(page)) if (a.do === 'go') todo.push(a.page)
  }
  return Object.keys(spec.pages)
    .filter(id => !seen.has(id))
    .map(id => ({
      path: `pages.${id}`,
      message: `Page "${id}" can never be reached: no go action from the start page leads to it. Either add a go action to "${id}" on a page the wearer can reach, or remove the page.`,
    }))
}

function lostResultFindings(spec: AppSpec, actions: Action[]): LintFinding[] {
  const used = usedKeys(spec)
  const out: LintFinding[] = []
  const seen = new Set<string>()
  for (const a of actions) {
    if ((a.do !== 'listen' && a.do !== 'pick' && a.do !== 'ask_ai') || used.has(a.into) || seen.has(a.into)) continue
    seen.add(a.into)
    out.push({
      path: `state.${a.into}`,
      message: `The ${a.do} action stores its result in "${a.into}", but nothing ever shows or uses "${a.into}". Either show it with {${a.into}} in a text, or use it in a push or another action, or remove the action.`,
    })
  }
  return out
}

// Found by the spoken test: "I'll say the prices" became listen, then add by 0. The spec is valid,
// the screen says "add a price", and the total never moves. Adding 0 is never what an app means.
function noOpFindings(actions: Action[]): LintFinding[] {
  const keys = [...new Set(actions.filter(a => a.do === 'add' && a.by === 0).map(a => (a as { key: string }).key))]
  return keys.map(key => ({
    path: `state.${key}`,
    message: `An add action adds 0 to "${key}", so "${key}" never changes. Spoken words cannot be turned into a number. Either add a fixed amount the wearer can see on screen, or answer "cannot" and offer the closest app that really works.`,
  }))
}

export function lintSpec(spec: AppSpec): LintFinding[] {
  const actions = allActions(spec)
  const perPage = Object.entries(spec.pages).flatMap(([id, page]) => [
    ...tapFinding(spec, id, page),
    ...swipeFindings(spec, id, page),
    ...menuFinding(spec, id, page),
    ...tickFindings(id, page),
    ...handBoxFindings(id, page),
    ...countdownFindings(spec, id, page, actions),
  ])
  return [...perPage, ...clockFindings(spec), ...unreachableFindings(spec), ...lostResultFindings(spec, actions), ...noOpFindings(actions)]
}
