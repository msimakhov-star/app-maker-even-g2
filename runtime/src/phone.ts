// Phone-side page inside the Even Realities app. Optional by design: everything also works by
// voice on the glasses. It mirrors what the glasses show (the lens), says how the open app is
// used, has a box to change it by typing, and lists the saved apps (open, rename, delete).
// main.ts owns all state and passes it in through `attachPhone` (actions), `publish` (what to
// show) and `showGlasses` (the view just drawn), so this file holds no app logic.
//
// Motion: Web Animations only, on transform, opacity and filter, short, and never for people who
// ask the system for reduced motion (they get the end state at once).

import type { AppSpec } from '@appmaker/shared'
import { SERVER } from './api.ts'
import { connView, pairingCode, type ServerState } from './conn.ts'
import { describeSpec, type PageSummary } from './describe.ts'
import type { View } from './host/display.ts'
import { lensBoxes } from './lens.ts'
import { startOrb } from './phone-orb.ts'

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

// ---- motion -----------------------------------------------------------------------------

const reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'

/** A critically damped spring with a little give (bounce 0.12) as a CSS linear() curve, for
 * things that move to a new place. WebViews without linear() get a strong ease-out instead. */
const SPRING = (() => {
  const supported = globalThis.CSS?.supports?.('animation-timing-function', 'linear(0, 1)') ?? false
  if (!supported) return EASE_OUT
  const pts: string[] = []
  const zeta = 0.78
  const w = 11
  const wd = w * Math.sqrt(1 - zeta * zeta)
  for (let i = 0; i <= 36; i++) {
    const t = (i / 36) * 0.7
    const v = 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + ((zeta * w) / wd) * Math.sin(wd * t))
    pts.push(v.toFixed(4))
  }
  pts[pts.length - 1] = '1'
  return `linear(${pts.join(', ')})`
})()

function play(node: Element, frames: Keyframe[], ms: number, easing = EASE_OUT, delay = 0): Animation | null {
  if (reduced() || typeof node.animate !== 'function') return null
  return node.animate(frames, { duration: ms, easing, delay, fill: 'backwards' })
}

/** Something new arrives: from slightly lower, soft and faded, never from nothing. */
const enter = (node: Element, delay = 0, dy = 6) =>
  play(node, [{ opacity: 0, transform: `translateY(${dy}px)`, filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], 240, EASE_OUT, delay)

/** The same element now says something else: a short blurred crossfade hides the swap. */
const swap = (node: Element) =>
  play(node, [{ opacity: 0.2, filter: 'blur(3px)' }, { opacity: 1, filter: 'blur(0)' }], 200)

// ---- status, details, server ------------------------------------------------------------

const logLines: string[] = []

function logLine(line: string) {
  logLines.push(`${new Date().toLocaleTimeString()} ${line}`)
  if (logLines.length > 40) logLines.shift()
  $('log').textContent = logLines.join('\n')
}

let statusIsError = false
/** The last status text as reported (the line under the lens shows a plainer version of it). */
let statusText: string | null = null
let server: ServerState = 'unknown'
let connShown = ''

/** Draws the status line from the last status and the last /health result. The health check runs
 * every 20 seconds, so the line only moves when what it says changed. */
function renderConn() {
  const v = connView(statusText, statusIsError, server)
  const pair = pairingCode(statusText)
  // The code has its own block below; the line must not say the same long thing twice.
  const sub = pair && v.state === 'ok' ? 'pairing Telegram' : v.sub
  const key = `${v.state}|${v.title}|${sub}`
  // Before the check: a refreshed code leaves the line the same but must still be shown.
  renderPair(pair)
  if (key === connShown) return
  const first = connShown === ''
  connShown = key
  $('serverDot').className = `dot ${v.state}`
  const line = $('status')
  line.replaceChildren(`${v.title} `, el('small', { text: `· ${sub}` }))
  if (!first) swap(line)
}

export function setStatus(text: string, error = false) {
  statusIsError = error
  statusText = text
  renderConn()
  logLine(`${error ? 'ERROR ' : ''}${text}`)
  ;(error ? console.error : console.log)(`[status] ${text}`)
}

export function setDetail(value: unknown) {
  $('detail').textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

let serverState = ''
async function checkServer() {
  const was = serverState
  try {
    const res = await fetch(`${SERVER}/health`)
    server = res.ok ? 'ok' : 'error'
    serverState = res.ok ? `Server reachable: ${SERVER}` : `Server answered ${res.status}: ${SERVER}`
  } catch {
    server = 'down'
    serverState = `Server not reachable: ${SERVER}`
  }
  $('detailsToggle').title = serverState
  renderConn()
  if (serverState !== was) logLine(serverState)
}

$('detailsToggle').addEventListener('click', () => {
  const box = $('detailsBox')
  box.hidden = !box.hidden
  $('detailsToggle').setAttribute('aria-expanded', String(!box.hidden))
  if (!box.hidden) {
    enter(box, 0, -4)
    void checkServer()
  }
})

// ---- Telegram pairing code --------------------------------------------------------------

let pairShown = ''
let scramble = 0
const SCRAMBLE = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'

/** The code settles one character at a time, left to right, like the glasses drawing it. */
function revealCode(node: HTMLElement, code: string) {
  cancelAnimationFrame(scramble)
  if (reduced()) return void (node.textContent = code)
  const t0 = performance.now()
  const step = (now: number) => {
    const settled = Math.floor((now - t0 - 120) / 70)
    let out = ''
    for (let i = 0; i < code.length; i++)
      out += i < settled ? code[i] : SCRAMBLE[Math.floor(Math.random() * SCRAMBLE.length)]
    node.textContent = out
    if (settled < code.length) scramble = requestAnimationFrame(step)
  }
  scramble = requestAnimationFrame(step)
}

function renderPair(pair: { code: string; bot: string } | null) {
  const box = $('pair')
  const key = pair ? `${pair.code}@${pair.bot}` : ''
  if (key === pairShown) return
  pairShown = key
  box.hidden = !pair
  if (!pair) return
  $('pairBot').textContent = `@${pair.bot}`
  $('pairCopy').textContent = 'Copy'
  enter(box)
  revealCode($('pairCode'), pair.code)
}

$('pairCopy').addEventListener('click', async () => {
  const code = pairingCode(statusText)?.code
  if (!code) return
  try {
    await navigator.clipboard.writeText(code)
    $('pairCopy').textContent = 'Copied'
  } catch {
    // No clipboard in this WebView: select the code so the system menu can copy it.
    const range = document.createRange()
    range.selectNodeContents($('pairCode'))
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(range)
  }
  swap($('pairCopy'))
})

// ---- header -----------------------------------------------------------------------------

/** null: follow the default (shown while there are no saved apps); else what the wearer chose. */
let heroChoice: boolean | null = null
function renderHero() {
  const show = heroChoice ?? view.apps.length === 0
  const hero = $('hero')
  const was = !hero.hidden
  hero.hidden = !show
  $('howBtn').setAttribute('aria-expanded', String(show))
  if (show && !was) enter(hero)
}
$('howBtn').addEventListener('click', () => {
  heroChoice = $('hero').hidden
  renderHero()
  if (heroChoice) $('hero').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest' })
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

const SVG = 'http://www.w3.org/2000/svg'
/** One icon from the sprite in index.html (createElement cannot make SVG). */
function icon(name: string, cls = ''): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  if (cls) svg.setAttribute('class', cls)
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(SVG, 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.append(use)
  return svg
}
const iconButton = (name: string, onclick: () => void, label: string) => {
  const b = el('button', { onclick, type: 'button', class: 'ib', label })
  b.append(icon(name))
  return b
}

/** A label on the left, what it does on the right. */
const row = (iconName: string, label: string, value: string, valueClass = '') =>
  el('div', { class: 'row' }, icon(iconName, 'ic'), el('span', { class: 'lbl', text: label }), el('span', { class: `val ${valueClass}`.trim(), text: value }))

// ---- the lens: what the glasses show ----------------------------------------------------

let lensShown = ''
let lensLayout = ''

/** Fits the 576 x 288 screen into the lens at its true layout, scaled as one piece, with a
 * small rim of dark glass around it. */
const RIM = 12
let lensWidth = 0
let fitQueued = 0
/** Runs a frame after the resize, and writes only when the width changed: setting the height
 * inside the observer's callback made it fire again ("ResizeObserver loop" in the simulator). */
function fitLens() {
  fitQueued = 0
  const lens = $('lens')
  const width = lens.clientWidth
  if (!width || width === lensWidth) return
  lensWidth = width
  const k = (width - 2 * RIM) / 576
  $('lensScreen').style.transform = `scale(${k})`
  lens.style.height = `${Math.round(288 * k + 2 * RIM)}px`
}
new ResizeObserver(() => {
  if (!fitQueued) fitQueued = requestAnimationFrame(fitLens)
}).observe($('lens'))

/** Called by main.ts after every draw of the glasses. A new page arrives with a short soft fade;
 * a text-only change on the same page (a countdown tick) is written in place. */
export function showGlasses(v: View) {
  const boxes = lensBoxes(v)
  // Screens build a new page object on every redraw, so compare what is drawn, not the object.
  const shown = JSON.stringify(boxes)
  if (shown === lensShown) return
  lensShown = shown
  const layout = JSON.stringify(boxes.map(b => [b.x, b.y, b.w, b.h, b.kind]))
  const screen = $('lensScreen')
  const nodes = boxes.map(b => {
    const node = el('div', { class: `box ${b.kind}` })
    node.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`
    if (b.kind === 'text') node.textContent = b.lines[0] ?? ''
    else for (const line of b.lines) node.append(el('div', { text: line }))
    return node
  })
  screen.replaceChildren(...nodes)
  $('lensText').textContent = boxes.map(b => b.lines.join(', ')).join('. ')
  // A new page fades in; a text change on the same page (a countdown tick) does not. Only the
  // start frame is given, so the fade ends on whatever the CSS says (dimmed while changing).
  if (layout !== lensLayout) {
    lensLayout = layout
    play(screen, [{ opacity: 0, offset: 0 }], 260)
  }
}

// ---- open app summary -------------------------------------------------------------------

const GESTURE_LABEL = [
  ['tap', 'Tap', 'tap'],
  ['swipe_up', 'Swipe up', 'up'],
  ['swipe_down', 'Swipe down', 'dn'],
] as const

function gestureRows(p: PageSummary, into: HTMLElement) {
  for (const [key, label, ic] of GESTURE_LABEL) {
    const text = p.gestures[key]
    into.append(row(ic, label, text ?? 'Nothing', text ? '' : 'none'))
  }
  if (p.countdown) into.append(row('timer', 'Timer', p.countdown))
}

function menuItems(p: PageSummary, into: HTMLElement) {
  for (const m of p.menu)
    into.append(
      el('div', { class: 'row two' }, icon('menu', 'ic'), el('div', { class: 'lbl' }, el('b', { text: m.label }), el('span', { text: m.does }))),
    )
}

function renderApp() {
  const open = view.app
  $('noApp').hidden = !!open
  $('appView').hidden = !open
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
    const summary = el('summary', { class: 'row' }, icon('pages', 'ic'), el('span', { class: 'lbl', text: `Other pages (${d.others.length})` }))
    summary.append(el('span', { class: 'val' }, icon('right')))
    const box = el('details', { class: 'more' }, summary)
    for (const p of d.others) {
      const rows = el('div', { class: 'rows' })
      gestureRows(p, rows)
      menuItems(p, rows)
      box.append(el('p', { class: 'sub-h', text: `Page "${p.id}"` }), rows)
    }
    others.append(box)
  }
  enter($('appView'))
}

let stopOrb: (() => void) | null = null

function renderChangeState() {
  const text = $<HTMLTextAreaElement>('changeText')
  const btn = $<HTMLButtonElement>('changeBtn')
  const busy = pending || view.working
  const off = busy || !view.canChange || !view.app
  text.disabled = off
  btn.disabled = off
  btn.setAttribute('aria-busy', String(busy))
  $('lens').classList.toggle('busy', busy)
  $('changeNote').setAttribute('aria-hidden', String(!busy))
  if (busy && !stopOrb) stopOrb = startOrb($<HTMLCanvasElement>('changeOrb'), 64)
  if (!busy && stopOrb) {
    stopOrb()
    stopOrb = null
  }
  btn.setAttribute('aria-label', busy ? 'Changing...' : 'Change')
  text.placeholder = busy
    ? 'Changing...'
    : view.app
      ? `Change ${view.app.spec.name}, e.g. add a reset`
      : 'Open an app to change it'
}

// ---- reply (question, refusal, result) --------------------------------------------------

export function setReply(kind: ReplyKind, text: string, options: string[] = []) {
  const box = $('reply')
  box.className = `reply ${kind}`
  box.hidden = false
  const body = el('div', { class: 'body' }, el('p', { class: 'msg', text }))
  box.replaceChildren(icon(REPLY_ICON[kind]), body)
  // The reply says why; the small status line must not say the same thing twice.
  if (kind === 'cannot' || kind === 'question') {
    // A refusal is not a connection problem: the line goes back to "Ready" and the reply box
    // (warning icon + colour) carries "not changed", so a green dot never pairs with bad news.
    statusText = kind === 'cannot' ? 'Ready · connected' : 'Answer below or on the glasses.'
    statusIsError = false
    renderConn()
  }
  enter(box)
  if (kind === 'question' && options.length) {
    const opts = el('div', { class: 'opts' })
    options.forEach((o, i) => {
      const b = button(o, () => void answer(o), 'pill')
      opts.append(b)
      play(b, [{ opacity: 0, transform: 'translateY(6px) scale(.97)' }, { opacity: 1, transform: 'none' }], 220, EASE_OUT, 80 + i * 45)
    })
    body.append(opts)
  }
}
const REPLY_ICON: Record<ReplyKind, string> = { ok: 'check', cannot: 'warn', question: 'ask', error: 'alert' }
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

/** Rebuilds the list and animates the difference (FLIP): rows that stay glide from where they
 * were, new rows fade in, removed rows fade out where they stood, and a row that turned into a
 * confirm or a rename field crossfades. `changed` is the row whose content just changed. */
function renderApps(changed: string | null = null) {
  const list = $('apps')
  const before = new Map<string, { node: HTMLElement; top: number }>()
  const listTop = list.getBoundingClientRect().top
  for (const li of Array.from(list.children) as HTMLElement[])
    if (li.dataset.id) before.set(li.dataset.id, { node: li, top: li.getBoundingClientRect().top - listTop })
  const hadRows = before.size > 0

  buildApps(list)

  if (reduced() || !hadRows) {
    if (!hadRows) Array.from(list.children).forEach((li, i) => enter(li, i * 35))
    return
  }
  const newTop = list.getBoundingClientRect().top
  const seen = new Set<string>()
  for (const li of Array.from(list.children) as HTMLElement[]) {
    const id = li.dataset.id ?? ''
    seen.add(id)
    const was = before.get(id)
    if (!was) {
      play(li, [{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], 220)
      continue
    }
    const dy = was.top - (li.getBoundingClientRect().top - newTop)
    if (Math.abs(dy) > 0.5) play(li, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], 380, SPRING)
    if (id === changed) swap(li)
  }
  for (const [id, was] of before) {
    if (seen.has(id)) continue
    const ghost = was.node
    ghost.classList.add('ghost')
    ghost.style.top = `${was.top}px`
    ghost.setAttribute('aria-hidden', 'true')
    ghost.inert = true
    list.append(ghost)
    const a = play(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }], 180)
    if (a) a.onfinish = () => ghost.remove()
    else ghost.remove()
  }
}

function buildApps(list: HTMLElement) {
  list.replaceChildren()
  $('noApps').hidden = view.apps.length > 0
  $('appsCount').textContent = view.apps.length ? ` · ${view.apps.length}` : ''
  renderHero()
  for (const a of view.apps) {
    const li = el('li')
    li.dataset.id = a.id
    if (editing === a.id) {
      const input = el('input')
      input.type = 'text'
      input.value = a.name
      input.maxLength = 20
      input.setAttribute('aria-label', `New name for ${a.name}`)
      const save = () => {
        const err = host?.rename(a.id, input.value) ?? null
        if (err) return setStatus(err, true)
        editing = null
        renderApps(a.id)
      }
      const cancel = () => {
        editing = null
        renderApps(a.id)
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') save()
        if (e.key === 'Escape') cancel()
      })
      li.classList.add('edit')
      li.append(input, button('Save', save, 'pill primary'), button('Cancel', cancel, 'pill'))
      list.append(li)
      queueMicrotask(() => {
        input.focus()
        input.select()
      })
      continue
    }
    if (deleting === a.id) {
      li.classList.add('edit')
      const keep = button('Keep', () => {
        deleting = null
        renderApps(a.id)
      }, 'pill')
      li.append(
        el('span', { class: 'lbl', text: `Delete "${a.name}"?` }),
        button('Delete', () => {
          deleting = null
          host?.remove(a.id)
        }, 'pill danger'),
        keep,
      )
      list.append(li)
      // The safe choice takes the focus, so a second tap in the same place does not delete.
      queueMicrotask(() => keep.focus({ preventScroll: true }))
      continue
    }
    if (a.open) li.classList.add('on')
    li.append(
      el('div', { class: 'name' }, el('b', { text: a.name }), el('span', { text: a.open ? 'On your glasses' : 'Saved' })),
      ...(a.open ? [] : [button('Open', () => host?.open(a.id), 'pill', `Open ${a.name} on the glasses`)]),
      iconButton('pencil', () => {
        editing = a.id
        deleting = null
        renderApps(a.id)
      }, `Rename ${a.name}`),
      iconButton('trash', () => {
        deleting = a.id
        editing = null
        renderApps(a.id)
      }, `Delete ${a.name}`),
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
  if (view.app && !next.app && !statusIsError && statusText?.startsWith('Running')) setStatus('Ready')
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
