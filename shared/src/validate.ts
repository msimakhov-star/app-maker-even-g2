// Checks an untrusted spec (straight from the LLM) against the contract in
// spec.ts and the device limits in limits.ts. Error messages name the exact
// path so they can be sent back to the LLM for one repair attempt.

import { LIMITS } from './limits.ts'
import {
  CONNECTORS,
  GESTURES,
  SPEC_VERSION,
  WRITE_CONNECTORS,
  type Action,
  type AppSpec,
  type ConnectorName,
} from './spec.ts'
import { refsIn, utf8Bytes } from './template.ts'

export type ValidationResult = { ok: true; spec: AppSpec } | { ok: false; errors: string[] }

/** Variables a list's onSelect actions may use besides state keys. */
const SELECT_VARS = ['index', 'item']

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStateValue = (v: unknown) => ['string', 'number', 'boolean'].includes(typeof v)

export function validateSpec(input: unknown): ValidationResult {
  const errors: string[] = []
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`)

  if (!isObj(input)) return { ok: false, errors: ['spec: must be a JSON object'] }
  const s = input

  if (s.version !== SPEC_VERSION) err('version', `must be ${SPEC_VERSION}`)
  if (typeof s.name !== 'string' || !s.name.trim()) err('name', 'required string')
  else if (s.name.length > LIMITS.appNameChars) err('name', `max ${LIMITS.appNameChars} chars, got ${s.name.length}`)
  if (s.about !== undefined && typeof s.about !== 'string') err('about', 'must be a string')

  const stateKeys = new Set<string>()
  if (!isObj(s.state)) err('state', 'must be an object of string, number or boolean values')
  else
    for (const [k, v] of Object.entries(s.state)) {
      if (!isStateValue(v)) err(`state.${k}`, 'must be a string, number or boolean')
      stateKeys.add(k)
    }

  if (!isObj(s.pages)) {
    err('pages', 'must be an object of pages')
    return { ok: false, errors }
  }
  const pageIds = Object.keys(s.pages)
  if (pageIds.length === 0) err('pages', 'needs at least one page')
  if (pageIds.length > LIMITS.pages) err('pages', `max ${LIMITS.pages} pages, got ${pageIds.length}`)
  if (typeof s.start !== 'string' || !(s.start in s.pages)) err('start', `must name one of the pages: ${pageIds.join(', ')}`)

  const checkText = (path: string, text: string, extraVars: string[] = []) => {
    for (const ref of refsIn(text))
      if (!stateKeys.has(ref) && !extraVars.includes(ref)) err(path, `{${ref}} is not a state key`)
  }

  const checkActions = (path: string, actions: unknown, extraVars: string[] = []) => {
    if (!Array.isArray(actions)) return err(path, 'must be a list of actions')
    if (actions.length > LIMITS.actionsPerHandler) err(path, `max ${LIMITS.actionsPerHandler} actions`)
    actions.forEach((a, i) => checkAction(`${path}[${i}]`, a, extraVars))
  }

  const checkAction = (path: string, a: unknown, extraVars: string[]) => {
    if (!isObj(a)) return err(path, 'must be an object')
    const needKey = () => {
      if (typeof a.key !== 'string' || !stateKeys.has(a.key)) err(`${path}.key`, 'must be a state key')
    }
    switch (a.do as Action['do']) {
      case 'set':
        needKey()
        if (!isStateValue(a.to)) err(`${path}.to`, 'must be a string, number or boolean')
        else if (typeof a.to === 'string') checkText(`${path}.to`, a.to, extraVars)
        break
      case 'add':
        needKey()
        if (typeof a.by !== 'number') err(`${path}.by`, 'must be a number')
        else if (typeof a.key === 'string' && isObj(s.state) && typeof s.state[a.key] !== 'number')
          err(`${path}.key`, 'add needs a number state key')
        break
      case 'toggle':
        needKey()
        if (typeof a.key === 'string' && isObj(s.state) && typeof s.state[a.key] !== 'boolean')
          err(`${path}.key`, 'toggle needs a boolean state key')
        break
      case 'go':
        if (typeof a.page !== 'string' || !(a.page in (s.pages as object))) err(`${path}.page`, 'must name a page')
        break
      case 'call': {
        const c = a.connector as ConnectorName
        if (!CONNECTORS.includes(c)) err(`${path}.connector`, `must be one of ${CONNECTORS.join(', ')}`)
        if (WRITE_CONNECTORS.includes(c) && a.confirm !== true) err(`${path}.confirm`, `${c} writes data, so confirm must be true`)
        if (a.args !== undefined) {
          if (!isObj(a.args)) err(`${path}.args`, 'must be an object of strings')
          else
            for (const [k, v] of Object.entries(a.args)) {
              if (typeof v !== 'string') err(`${path}.args.${k}`, 'must be a string')
              else checkText(`${path}.args.${k}`, v, extraVars)
            }
        }
        if (a.into !== undefined && (typeof a.into !== 'string' || !stateKeys.has(a.into)))
          err(`${path}.into`, 'must be a state key')
        break
      }
      case 'ask_ai':
        if (typeof a.prompt !== 'string' || !a.prompt.trim()) err(`${path}.prompt`, 'required string')
        else checkText(`${path}.prompt`, a.prompt, extraVars)
        if (typeof a.into !== 'string' || !stateKeys.has(a.into)) err(`${path}.into`, 'must be a state key')
        break
      default:
        err(`${path}.do`, 'must be one of set, add, toggle, go, call, ask_ai')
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
        if (!Array.isArray(c.items) || c.items.length === 0) return err(`${cp}.items`, 'needs at least one item')
        if (c.items.length > LIMITS.listItems) err(`${cp}.items`, `max ${LIMITS.listItems} items, got ${c.items.length}`)
        c.items.forEach((it, j) => {
          if (typeof it !== 'string') return err(`${cp}.items[${j}]`, 'must be a string')
          if (it.length > LIMITS.listItemChars) err(`${cp}.items[${j}]`, `max ${LIMITS.listItemChars} chars`)
          chars += it.length
          checkText(`${cp}.items[${j}]`, it)
        })
        if (c.onSelect !== undefined) checkActions(`${cp}.onSelect`, c.onSelect, SELECT_VARS)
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
  }

  return errors.length ? { ok: false, errors } : { ok: true, spec: s as unknown as AppSpec }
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
