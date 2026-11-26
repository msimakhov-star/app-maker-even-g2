// Phone-side page inside the Even Realities app. Optional by design: everything also works by
// voice on the glasses. It shows the saved apps (rename, delete, open), a plain-language summary of
// the open app, and a box to change it by typing. main.ts owns all state and passes it in through
// `attachPhone` (actions) and `publish` (what to show), so this file holds no app logic.

import type { AppSpec } from '@appmaker/shared'
import { SERVER } from './api.ts'
import { describeSpec, type PageSummary } from './describe.ts'

export interface PhoneHost {
  /** Returns an error text, or null when renamed. */
  rename(id: string, name: string): string | null
  remove(id: string): void
  open(id: string): void
  /** Changes the open app with the typed request (the same path as change by voice). */
  change(text: string): Promise<void>
  /** Answers the one question the server asked. */
  answer(option: string): Promise<void>
}

export interface PhoneView {
  apps: { id: string; name: string; open: boolean }[]
  app: { spec: AppSpec } | null
  /** False while the glasses are busy (recording, building, confirming). */
  canChange: boolean
  /** True while the glasses are making or changing an app. */
  working: boolean
}

export type ReplyKind = 'ok' | 'cannot' | 'question' | 'error'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

let host: PhoneHost | null = null
let view: PhoneView = { apps: [], app: null, canChange: false, working: false }
let pending = false
let editing: string | null = null
let deleting: string | null = null
let shownKey = ''

// ---- status, details, server ------------------------------------------------------------

const logLines: string[] = []

function logLine(line: string) {
  logLines.push(`${new Date().toLocaleTimeString()} ${line}`)
  if (logLines.length > 40) logLines.shift()
  $('log').textContent = logLines.join('\n')
}

let statusIsError = false

export function setStatus(text: string, error = false) {
  statusIsError = error
  const el = $('status')
  el.textContent = text
  el.classList.toggle('error', error)
  logLines.push(`${new Date().toLocaleTimeString()} ${error ? 'ERROR ' : ''}${text}`)
  if (logLines.length > 40) logLines.shift()
  $('log').textContent = logLines.join('\n')
  ;(error ? console.error : console.log)(`[status] ${text}`)
}

export function setDetail(value: unknown) {
  $('detail').textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

let serverState = ''
async function checkServer() {
  const dot = $('serverDot')
  const was = serverState
  try {
    const res = await fetch(`${SERVER}/health`)
    dot.className = `dot ${res.ok ? 'ok' : 'bad'}`
    serverState = res.ok ? `Server reachable: ${SERVER}` : `Server answered ${res.status}: ${SERVER}`
  } catch {
    dot.className = 'dot bad'
    serverState = `Server not reachable: ${SERVER}`
  }
  dot.title = serverState
  if (serverState !== was) logLine(serverState)
}

$('detailsToggle').addEventListener('click', () => {
  const box = $('detailsBox')
  box.hidden = !box.hidden
  $('detailsToggle').setAttribute('aria-expanded', String(!box.hidden))
  if (!box.hidden) void checkServer()
})

// ---- small DOM helper -------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; text?: string; onclick?: () => void; type?: string; label?: string } = {},
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (props.class) node.className = props.class
  if (props.text !== undefined) node.textContent = props.text
  if (props.type) node.setAttribute('type', props.type)
  if (props.label) node.setAttribute('aria-label', props.label)
  if (props.onclick) node.addEventListener('click', props.onclick)
  for (const k of kids) node.append(k)
  return node
}
const button = (text: string, onclick: () => void, cls = '', label?: string) =>
  el('button', { text, onclick, type: 'button', class: cls, label })

// ---- open app summary -------------------------------------------------------------------

const GESTURE_LABEL = [
  ['tap', 'Tap'],
  ['swipe_up', 'Swipe up'],
  ['swipe_down', 'Swipe down'],
] as const

function gestureRows(p: PageSummary, into: HTMLElement) {
  for (const [key, label] of GESTURE_LABEL) {
    const text = p.gestures[key]
    into.append(el('dt', { text: label }), el('dd', { text: text ?? 'Nothing', class: text ? '' : 'none' }))
  }
  if (p.countdown) into.append(el('dt', { text: 'Timer' }), el('dd', { text: p.countdown }))
}

function menuItems(p: PageSummary, into: HTMLElement) {
  for (const m of p.menu) into.append(el('li', {}, el('b', { text: m.label }), el('span', { text: m.does })))
}

function renderApp() {
  const open = view.app
  $('noApp').hidden = !!open
  $('appView').hidden = !open
  $('change').hidden = !open
  if (!open) return
  const d = describeSpec(open.spec)
  $('appName').textContent = d.name
  $('appAbout').textContent = d.about ?? ''
  $('appAbout').hidden = !d.about
  const g = $('gestures')
  g.replaceChildren()
  gestureRows(d.start, g)
  $('menuBox').hidden = d.start.menu.length === 0
  const menu = $('menu')
  menu.replaceChildren()
  menuItems(d.start, menu)
  const others = $('othersBox')
  others.replaceChildren()
  if (d.others.length) {
    const box = el('details', { class: 'more' }, el('summary', { text: `Other pages (${d.others.length})` }))
    for (const p of d.others) {
      const dl = el('dl', { class: 'sum' })
      gestureRows(p, dl)
      const ul = el('ul', { class: 'menu' })
      menuItems(p, ul)
      box.append(el('p', { class: 'menu-title', text: `Page "${p.id}"` }), dl, ul)
    }
    others.append(box)
  }
}

function renderChangeState() {
  const text = $<HTMLTextAreaElement>('changeText')
  const btn = $<HTMLButtonElement>('changeBtn')
  const off = pending || view.working || !view.canChange
  text.disabled = off
  btn.disabled = off
  btn.textContent = pending || view.working ? 'Changing...' : 'Change'
}

// ---- reply (question, refusal, result) --------------------------------------------------

export function setReply(kind: ReplyKind, text: string, options: string[] = []) {
  const box = $('reply')
  box.className = kind
  box.hidden = false
  box.replaceChildren(el('p', { class: 'msg', text }))
  // The reply says why; the small status line must not say the same thing twice.
  if (kind === 'cannot' || kind === 'question') {
    $('status').textContent = kind === 'cannot' ? 'The app was not changed.' : 'Answer below or on the glasses.'
    $('status').classList.remove('error')
  }
  if (kind === 'question' && options.length) {
    const opts = el('div', { class: 'opts' })
    for (const o of options) opts.append(button(o, () => void answer(o)))
    box.append(opts)
  }
}
export const clearReply = () => {
  $('reply').hidden = true
  $('reply').replaceChildren()
}

async function answer(option: string) {
  if (!host || pending) return
  pending = true
  clearReply()
  renderChangeState()
  try {
    await host.answer(option)
  } finally {
    pending = false
    renderChangeState()
  }
}

// ---- my apps ----------------------------------------------------------------------------

function renderApps() {
  const list = $('apps')
  list.replaceChildren()
  $('noApps').hidden = view.apps.length > 0
  for (const a of view.apps) {
    const li = el('li')
    if (editing === a.id) {
      const input = el('input', { class: '' })
      input.type = 'text'
      input.value = a.name
      input.maxLength = 20
      input.setAttribute('aria-label', `New name for ${a.name}`)
      const save = () => {
        const err = host?.rename(a.id, input.value) ?? null
        if (err) return setStatus(err, true)
        editing = null
        renderApps()
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') save()
        if (e.key === 'Escape') cancel()
      })
      const cancel = () => {
        editing = null
        renderApps()
      }
      li.append(el('div', { class: 'edit' }, input, button('Save', save, 'primary'), button('Cancel', cancel)))
      list.append(li)
      queueMicrotask(() => {
        input.focus()
        input.select()
      })
      continue
    }
    if (deleting === a.id) {
      li.append(
        el(
          'div',
          { class: 'edit' },
          el('span', { class: 'app-name', text: `Delete "${a.name}"?` }),
          button('Delete', () => {
            deleting = null
            host?.remove(a.id)
          }, 'danger'),
          button('Keep', () => {
            deleting = null
            renderApps()
          }),
        ),
      )
      list.append(li)
      continue
    }
    const name = el('span', { class: 'app-name', text: a.name })
    if (a.open) name.append(el('small', { text: 'open' }))
    li.append(
      el(
        'div',
        { class: 'app-row' },
        name,
        el(
          'div',
          { class: 'app-actions' },
          ...(a.open ? [] : [button('Open', () => host?.open(a.id), 'quiet', `Open ${a.name} on the glasses`)]),
          button('Rename', () => {
            editing = a.id
            renderApps()
          }, 'quiet', `Rename ${a.name}`),
          button('Delete', () => {
            deleting = a.id
            renderApps()
          }, 'quiet', `Delete ${a.name}`),
        ),
      ),
    )
    list.append(li)
  }
}

// ---- wiring -----------------------------------------------------------------------------

/** Called by main.ts on every redraw of the glasses. Only touches the page when something it shows
 * changed, so typing in the box or a rename in progress is never interrupted. */
export function publish(next: PhoneView) {
  const appsKey = next.apps.map(a => `${a.id}|${a.name}|${a.open}`).join('\n')
  const specChanged = next.app?.spec !== view.app?.spec
  // The status line is the last thing that happened. Once the wearer has left the app, "Running"
  // reads as if it were still open, so it is replaced. An error stays until something replaces it.
  if (view.app && !next.app && !statusIsError && $('status').textContent?.startsWith('Running')) setStatus('Ready')
  view = next
  renderChangeState()
  if (specChanged) renderApp()
  if (appsKey !== shownKey && editing === null) {
    shownKey = appsKey
    renderApps()
  }
}

export function attachPhone(h: PhoneHost) {
  host = h
  $('change').addEventListener('submit', async e => {
    e.preventDefault()
    const box = $<HTMLTextAreaElement>('changeText')
    const text = box.value.trim()
    if (!text || pending || !view.canChange) return
    pending = true
    clearReply()
    renderChangeState()
    try {
      await h.change(text)
      box.value = ''
    } finally {
      pending = false
      renderChangeState()
    }
  })
  $('changeText').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      $<HTMLFormElement>('change').requestSubmit()
    }
  })
  void checkServer()
  setInterval(checkServer, 20000)
}
