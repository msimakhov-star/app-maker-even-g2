// Checks an untrusted spec (straight from the LLM) against the contract in
// spec.ts and the device limits in limits.ts. Error messages name the exact
// path so they can be sent back to the LLM for one repair attempt.

import { LIMITS } from './limits.ts'
import {
  ACTIONS,
  CONNECTORS,
  GESTURES,
  READ_CONNECTORS,
  SPEC_VERSION,
  TICKED,
  WRITE_CONNECTORS,
  type AppSpec,
  type ConnectorName,
} from './spec.ts'
import { badRefs, refsIn, utf8Bytes } from './template.ts'

export type ValidationResult = { ok: true; spec: AppSpec } | { ok: false; errors: string[] }

/** Variables a list's onSelect actions may use besides state keys. */
const SELECT_VARS = ['index', 'item']

type Kind = 'string' | 'number' | 'boolean' | 'list'

/** What an action list may use, depending on where it sits. */
interface Ctx {
  /** Extra {vars} besides state keys. */
  vars: string[]
  /** Set inside the onSelect of a list bound to a state key. */
  select?: { key: string; ticks: boolean }
  /** Set inside the onSelect of a list with fixed items: the item templates {item} can stand for. */
  selectItems?: string[]
  /** Set inside countdown.then: nobody is touching the glasses, so no recording can start. */
  inCountdown?: boolean
}
const NO_CTX: Ctx = { vars: [] }

/** Every well-formed action with where it sits, kept for the connector-text safety check. */
interface SeenAction {
  path: string
  a: Record<string, unknown>
  selectKey?: string
  selectItems?: string[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isScalar = (v: unknown) => ['string', 'number', 'boolean'].includes(typeof v)
const kindOf = (v: unknown): Kind | undefined => (Array.isArray(v) ? 'list' : isScalar(v) ? (typeof v as Kind) : undefined)

export function validateSpec(input: unknown): ValidationResult {
  const errors: string[] = []
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`)

  if (!isObj(input)) return { ok: false, errors: ['spec: must be a JSON object'] }
  const s = input

  if (s.version !== SPEC_VERSION) err('version', `must be ${SPEC_VERSION}`)
  if (typeof s.name !== 'string' || !s.name.trim()) err('name', 'required string')
  else if (s.name.length > LIMITS.appNameChars) err('name', `max ${LIMITS.appNameChars} chars, got ${s.name.length}`)
  if (s.about !== undefined && typeof s.about !== 'string') err('about', 'must be a string')

  // key -> kind. A key whose value is invalid is still a key (kind undefined), so one bad value
  // does not bury the real error under "not a state key" errors.
  const kinds = new Map<string, Kind | undefined>()
  if (!isObj(s.state)) err('state', 'must be an object of string, number, boolean or list values')
  else
    for (const [k, v] of Object.entries(s.state)) {
      kinds.set(k, kindOf(v))
      if (Array.isArray(v)) checkListValue(`state.${k}`, v, err)
      else if (!isScalar(v)) err(`state.${k}`, 'must be a string, number, boolean or list of strings')
    }
  const isKey = (k: unknown): k is string => typeof k === 'string' && kinds.has(k)
  const isKind = (k: unknown, kind: Kind): k is string => isKey(k) && kinds.get(k) === kind

  if (!isObj(s.pages)) {
    err('pages', 'must be an object of pages')
    return { ok: false, errors }
  }
  const pageIds = Object.keys(s.pages)
  if (pageIds.length === 0) err('pages', 'needs at least one page')
  if (pageIds.length > LIMITS.pages) err('pages', `max ${LIMITS.pages} pages, got ${pageIds.length}`)
  if (typeof s.start !== 'string' || !Object.hasOwn(s.pages, s.start)) err('start', `must name one of the pages: ${pageIds.join(', ')}`)

  const checkText = (path: string, text: string, ctx: Ctx = NO_CTX) => {
    for (const bad of badRefs(text))
      err(path, `${bad} is not a valid reference. Use {key}, {key:mmss}, {key.length}, {key.left} or {key.done}`)
    for (const { key, prop, format } of refsIn(text)) {
      const ref = `{${key}${prop ? `.${prop}` : ''}${format ? `:${format}` : ''}}`
      if (ctx.vars.includes(key)) {
        if (prop || format) err(path, `${ref}: {${key}} takes no .length, .left, .done or :mmss`)
      } else if (!kinds.has(key)) err(path, `{${key}} is not a state key`)
      else {
        if (prop && kinds.get(key) !== 'list') err(path, `${ref}: .${prop} needs a list state key`)
        if (format && kinds.get(key) !== 'number') err(path, `${ref}: :mmss needs a number state key`)
      }
    }
  }

  // Every well-formed action with where it sits, kept for the connector-text safety check below.
  const seen: SeenAction[] = []

  const checkActions = (path: string, actions: unknown, ctx: Ctx = NO_CTX) => {
    if (!Array.isArray(actions)) return err(path, 'must be a list of actions')
    if (actions.length > LIMITS.actionsPerHandler) err(path, `max ${LIMITS.actionsPerHandler} actions`)
    actions.forEach((a, i) => checkAction(`${path}[${i}]`, a, ctx))
  }

  const checkAction = (path: string, a: unknown, ctx: Ctx) => {
    if (!isObj(a)) return err(path, 'must be an object')
    seen.push({ path, a, selectKey: ctx.select?.key, selectItems: ctx.selectItems })
    const needKey = () => {
      if (!isKey(a.key)) err(`${path}.key`, 'must be a state key')
    }
    const needList = (what: string) => {
      if (!isKind(a.key, 'list')) err(`${path}.key`, `${what} needs a list state key (a state value like [])`)
    }
    const needStringKey = (field: 'into') => {
      if (!isKind(a[field], 'string')) err(`${path}.${field}`, 'must be a string state key')
    }
    const needSelect = (what: string, needTicks: boolean) => {
      const sel = ctx.select
      if (!sel || sel.key !== a.key)
        err(path, `${what} is only valid in the onSelect of a list container with itemsFrom "${String(a.key)}"`)
      else if (needTicks && !sel.ticks) err(path, `${what} needs ticks: true on the list container`)
    }
    switch (a.do) {
      case 'set':
        needKey()
        if (isKind(a.key, 'list')) err(`${path}.key`, 'set cannot change a list; use push, tick, untick_all or remove')
        if (!isScalar(a.to)) err(`${path}.to`, 'must be a string, number or boolean')
        else {
          if (typeof a.to === 'string') checkText(`${path}.to`, a.to, ctx)
          // The engine stores a string `to` as a string, so "30" in a number key breaks {n:mmss}.
          const want = isKey(a.key) ? kinds.get(a.key) : undefined
          if (want && want !== 'list' && typeof a.to !== want)
            err(`${path}.to`, `must be a ${want} because "${String(a.key)}" is a ${want}${want === 'number' ? ' (write 30, not "30")' : want === 'boolean' ? ' (write true or false)' : ''}`)
        }
        break
      case 'add':
        needKey()
        if (typeof a.by !== 'number') err(`${path}.by`, 'must be a number')
        else if (isKey(a.key) && kinds.get(a.key) !== 'number') err(`${path}.key`, 'add needs a number state key')
        break
      case 'toggle':
        needKey()
        if (isKey(a.key) && kinds.get(a.key) !== 'boolean') err(`${path}.key`, 'toggle needs a boolean state key')
        break
      case 'go':
        if (typeof a.page !== 'string' || !Object.hasOwn(s.pages as object, a.page)) err(`${path}.page`, 'must name a page')
        break
      case 'call': {
        const c = a.connector as ConnectorName
        if (!CONNECTORS.includes(c)) err(`${path}.connector`, `must be one of ${CONNECTORS.join(', ')}`)
        if (WRITE_CONNECTORS.includes(c) && a.confirm !== true) err(`${path}.confirm`, `${c} writes data, so confirm must be true`)
        const args = isObj(a.args) ? a.args : {}
        // Without args.text the connector answers "Nothing to send" after the wearer has already confirmed.
        if (WRITE_CONNECTORS.includes(c) && (typeof args.text !== 'string' || !args.text.trim()))
          err(`${path}.args.text`, `${c} needs args.text`)
        if (a.args !== undefined) {
          if (!isObj(a.args)) err(`${path}.args`, 'must be an object of strings')
          else
            for (const [k, v] of Object.entries(a.args)) {
              if (typeof v !== 'string') err(`${path}.args.${k}`, 'must be a string')
              else checkText(`${path}.args.${k}`, v, ctx)
            }
        }
        if (c === 'telegram.remind') checkRemind(path, args, kinds, err)
        if (a.into !== undefined) needStringKey('into')
        break
      }
      case 'ask_ai':
        if (typeof a.prompt !== 'string' || !a.prompt.trim()) err(`${path}.prompt`, 'required string')
        else checkText(`${path}.prompt`, a.prompt, ctx)
        needStringKey('into')
        break
      case 'push':
        needList('push')
        if (typeof a.value !== 'string' || !a.value.trim()) err(`${path}.value`, 'required non-empty string')
        else checkText(`${path}.value`, a.value, ctx)
        break
      case 'tick':
        needList('tick')
        needSelect('tick', true)
        break
      case 'untick_all':
        needList('untick_all')
        break
      case 'remove':
        needList('remove')
        if (a.which !== 'selected' && a.which !== 'ticked' && a.which !== 'all')
          err(`${path}.which`, 'must be "selected", "ticked" or "all"')
        else if (a.which === 'selected') needSelect('remove with which "selected"', false)
        break
      case 'listen':
        needStringKey('into')
        if (a.hint !== undefined) {
          if (typeof a.hint !== 'string') err(`${path}.hint`, 'must be a string')
          else if (a.hint.length > LIMITS.hintChars) err(`${path}.hint`, `max ${LIMITS.hintChars} chars, got ${a.hint.length}`)
        }
        if (ctx.inCountdown) err(path, 'listen cannot run in countdown.then: nobody has started a recording')
        break
      case 'pick':
        needStringKey('into')
        if (!Array.isArray(a.from) || a.from.length < 2 || a.from.length > LIMITS.pickOptions)
          err(`${path}.from`, `needs 2 to ${LIMITS.pickOptions} options`)
        else
          a.from.forEach((o, i) => {
            if (typeof o !== 'string' || !o.trim()) err(`${path}.from[${i}]`, 'must be a non-empty string')
            else if (o.length > LIMITS.pickOptionChars) err(`${path}.from[${i}]`, `max ${LIMITS.pickOptionChars} chars`)
          })
        break
      default:
        err(`${path}.do`, `must be one of ${ACTIONS.join(', ')}`)
    }
  }

  for (const [pid, page] of Object.entries(s.pages)) {
    const p = `pages.${pid}`
    if (!isObj(page)) {
      err(p, 'must be an object')
      continue
    }
    if (!Array.isArray(page.containers) || page.containers.length === 0) {
      err(`${p}.containers`, 'needs at least one container')
      continue
    }
    if (page.containers.length > LIMITS.containersPerPage)
      err(`${p}.containers`, `max ${LIMITS.containersPerPage} per page, got ${page.containers.length}`)

    const ids = new Set<string>()
    let inputs = 0
    // Static text only. A list bound to state is clipped to fit when it is drawn.
    let chars = 0
    page.containers.forEach((c, i) => {
      const cp = `${p}.containers[${i}]`
      if (!isObj(c)) return err(cp, 'must be an object')
      if (typeof c.id !== 'string' || !c.id) err(`${cp}.id`, 'required string')
      else {
        if (c.id.length > LIMITS.containerIdChars) err(`${cp}.id`, `max ${LIMITS.containerIdChars} chars`)
        if (ids.has(c.id)) err(`${cp}.id`, `duplicate id "${c.id}" on this page`)
        ids.add(c.id)
      }
      if (c.input === true) inputs++
      checkLayout(cp, c, err)
      if (c.type === 'text') {
        if (typeof c.text !== 'string') return err(`${cp}.text`, 'required string')
        if (c.text.length > LIMITS.textChars) err(`${cp}.text`, `max ${LIMITS.textChars} chars, got ${c.text.length}`)
        chars += c.text.length
        checkText(`${cp}.text`, c.text)
      } else if (c.type === 'list') {
        const hasItems = c.items !== undefined
        const hasFrom = c.itemsFrom !== undefined
        if (hasItems === hasFrom) err(cp, 'give exactly one of items or itemsFrom')
        if (hasItems) {
          if (c.ticks !== undefined) err(`${cp}.ticks`, 'only valid with itemsFrom')
          if (c.empty !== undefined) err(`${cp}.empty`, 'only valid with itemsFrom')
          if (!Array.isArray(c.items) || c.items.length === 0) return err(`${cp}.items`, 'needs at least one item')
          if (c.items.length > LIMITS.listItems) err(`${cp}.items`, `max ${LIMITS.listItems} items, got ${c.items.length}`)
          c.items.forEach((it, j) => {
            if (typeof it !== 'string') return err(`${cp}.items[${j}]`, 'must be a string')
            if (it.length > LIMITS.listItemChars) err(`${cp}.items[${j}]`, `max ${LIMITS.listItemChars} chars`)
            chars += it.length
            checkText(`${cp}.items[${j}]`, it)
          })
          if (c.onSelect !== undefined)
            checkActions(`${cp}.onSelect`, c.onSelect, {
              vars: SELECT_VARS,
              selectItems: c.items.filter((it): it is string => typeof it === 'string'),
            })
        } else if (hasFrom) {
          if (!isKind(c.itemsFrom, 'list')) err(`${cp}.itemsFrom`, 'must be a list state key (a state value like [])')
          if (c.ticks !== undefined && typeof c.ticks !== 'boolean') err(`${cp}.ticks`, 'must be true or false')
          if (c.empty !== undefined) {
            if (typeof c.empty !== 'string') err(`${cp}.empty`, 'must be a string')
            else if (c.empty.length > LIMITS.emptyChars) err(`${cp}.empty`, `max ${LIMITS.emptyChars} chars, got ${c.empty.length}`)
          }
          if (c.onSelect !== undefined)
            checkActions(`${cp}.onSelect`, c.onSelect, {
              vars: SELECT_VARS,
              ...(typeof c.itemsFrom === 'string' ? { select: { key: c.itemsFrom, ticks: c.ticks === true } } : {}),
            })
        } else if (c.onSelect !== undefined) checkActions(`${cp}.onSelect`, c.onSelect, { vars: SELECT_VARS })
      } else err(`${cp}.type`, 'must be "text" or "list"')
    })
    if (inputs > 1) err(`${p}.containers`, 'only one container per page can have input: true')
    if (chars > LIMITS.pageChars) err(`${p}`, `page text is ${chars} chars, max ${LIMITS.pageChars}`)

    if (page.on !== undefined) {
      if (!isObj(page.on)) err(`${p}.on`, 'must be an object')
      else
        for (const [g, acts] of Object.entries(page.on)) {
          if (!GESTURES.includes(g as never)) err(`${p}.on.${g}`, `unknown gesture, use ${GESTURES.join(', ')}`)
          checkActions(`${p}.on.${g}`, acts)
        }
    }

    if (page.menu !== undefined) {
      if (!Array.isArray(page.menu)) err(`${p}.menu`, 'must be a list')
      else {
        if (page.menu.length > LIMITS.menuItems) err(`${p}.menu`, `max ${LIMITS.menuItems} items`)
        page.menu.forEach((m, i) => {
          const mp = `${p}.menu[${i}]`
          if (!isObj(m)) return err(mp, 'must be an object')
          if (typeof m.label !== 'string' || !m.label) err(`${mp}.label`, 'required string')
          else if (utf8Bytes(m.label) > LIMITS.menuLabelBytes) err(`${mp}.label`, `max ${LIMITS.menuLabelBytes} UTF-8 bytes`)
          checkActions(`${mp}.do`, m.do)
        })
      }
    }

    if (page.countdown !== undefined) {
      const cp = `${p}.countdown`
      if (!isObj(page.countdown)) err(cp, 'must be an object with key and optional then')
      else {
        if (!isKind(page.countdown.key, 'number')) err(`${cp}.key`, 'must be a number state key')
        if (page.countdown.then !== undefined) checkActions(`${cp}.then`, page.countdown.then, { vars: [], inCountdown: true })
      }
    }
  }

  checkConnectorText(seen, err)

  return errors.length ? { ok: false, errors } : { ok: true, spec: s as unknown as AppSpec }
}

/** A list state value: at most LIMITS.listItems strings, each at most LIMITS.listStateItemChars
 * long (a leading tick prefix does not count). */
function checkListValue(path: string, list: unknown[], err: (p: string, m: string) => void) {
  if (list.length > LIMITS.listItems) err(path, `a list holds at most ${LIMITS.listItems} items, got ${list.length}`)
  list.forEach((it, i) => {
    if (typeof it !== 'string') return err(`${path}[${i}]`, 'list items must be strings')
    const text = it.startsWith(TICKED) ? it.slice(TICKED.length) : it
    if (text.length > LIMITS.listStateItemChars) err(`${path}[${i}]`, `max ${LIMITS.listStateItemChars} chars`)
  })
}

/** Safety rule: text that came from a read connector must never reach the model.
 * Keys that a read connector writes are tainted, and so is any key built from a tainted key
 * (set, push), until nothing changes. An ask_ai prompt may not reference a tainted key.
 * listen does not taint: the wearer's own words are not third-party text. */
function checkConnectorText(
  seen: SeenAction[],
  err: (p: string, m: string) => void,
) {
  const tainted = new Set<string>()
  for (const { a } of seen)
    if (a.do === 'call' && READ_CONNECTORS.includes(a.connector as ConnectorName) && typeof a.into === 'string') tainted.add(a.into)

  const reachesTainted = (template: unknown) =>
    typeof template === 'string' && refsIn(template).some(r => tainted.has(r.key))
  // {item} is tainted when the list it comes from is bound to a tainted key or has a tainted fixed item.
  const itemTainted = (e: SeenAction) =>
    (e.selectKey !== undefined && tainted.has(e.selectKey)) || (e.selectItems ?? []).some(reachesTainted)
  const reaches = (e: SeenAction, template: unknown) =>
    reachesTainted(template) || (typeof template === 'string' && itemTainted(e) && refsIn(template).some(r => r.key === 'item'))
  for (let changed = true; changed; ) {
    changed = false
    for (const e of seen) {
      const { a } = e
      const source = a.do === 'set' ? a.to : a.do === 'push' ? a.value : undefined
      if (typeof a.key === 'string' && !tainted.has(a.key) && reaches(e, source)) {
        tainted.add(a.key)
        changed = true
      }
    }
  }

  for (const e of seen) {
    const { path, a } = e
    if (a.do !== 'ask_ai' || typeof a.prompt !== 'string') continue
    const hit = refsIn(a.prompt).find(r => tainted.has(r.key) || (r.key === 'item' && itemTainted(e)))
    if (hit) err(`${path}.prompt`, `{${hit.key}} holds text from a connector; text from a connector must never reach the model`)
  }
}

function checkLayout(path: string, c: Record<string, unknown>, err: (p: string, m: string) => void) {
  const keys = ['x', 'y', 'w', 'h'] as const
  const given = keys.filter(k => c[k] !== undefined)
  if (given.length === 0) return
  if (given.length !== 4) return err(path, 'give all of x, y, w, h or none of them')
  for (const k of keys) if (typeof c[k] !== 'number' || (c[k] as number) < 0) err(`${path}.${k}`, 'must be a number >= 0')
  const x = c.x as number, y = c.y as number, w = c.w as number, h = c.h as number
  if (x + w > LIMITS.screenWidth || y + h > LIMITS.screenHeight)
    err(path, `must fit inside ${LIMITS.screenWidth}x${LIMITS.screenHeight}`)
}

/** telegram.remind needs text and minutes. A literal minutes value is checked here. A templated one must
 * be exactly "{key}" for a number state key: the server rejects anything else, and a text key never
 * holds whole minutes. */
function checkRemind(path: string, a: Record<string, unknown>, kinds: Map<string, Kind | undefined>, err: (path: string, msg: string) => void) {
  if (typeof a.text === 'string' && a.text.length > LIMITS.remindChars) err(`${path}.args.text`, `at most ${LIMITS.remindChars} characters`)
  if (typeof a.minutes !== 'string' || !a.minutes.trim()) err(`${path}.args.minutes`, 'telegram.remind needs minutes, as a string')
  else if (a.minutes.includes('{')) {
    const t = a.minutes.trim()
    const ref = refsIn(t)[0]
    if (!ref || t !== `{${ref.key}}` || kinds.get(ref.key) !== 'number')
      err(`${path}.args.minutes`, 'a templated minutes must be exactly {key} for a number state key, for example "{mins}"')
  } else {
    const n = Number(a.minutes)
    if (!Number.isInteger(n) || n < 1 || n > LIMITS.remindMinutes)
      err(`${path}.args.minutes`, `whole minutes from 1 to ${LIMITS.remindMinutes}`)
  }
}
