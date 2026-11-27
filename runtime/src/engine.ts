// Runs a generated app: holds its state and current page, and executes actions.
// Pure apart from the injected Io, so it is tested without glasses or server.

import { fill, isTicked, LIMITS, READ_CONNECTORS, TICKED, tickText, type Action, type AppSpec, type Page, type StateValue } from '@appmaker/shared'
import { isPlaceholder } from './render.ts'

export interface Session {
  spec: AppSpec
  page: string
  state: Record<string, StateValue>
}

export interface Io {
  ask(prompt: string): Promise<string>
  call(connector: string, args: Record<string, string>): Promise<{ ok: boolean; text: string }>
  /** Shows a yes/no question on the glasses. Resolves true only on an explicit yes. */
  confirm(question: string): Promise<boolean>
  /** Records the wearer's voice and returns the words ('' when nothing was heard). */
  listen(hint: string): Promise<string>
  /** 0 up to but not including 1. Injected so tests are deterministic. */
  random(): number
  /** Called after each remote step so the glasses can redraw mid-sequence. */
  changed(): void
}

/** Longest text we store from the server, so a page stays inside the display limits. */
const MAX_REMOTE_TEXT = 200

/** The page the session is on. */
export const currentPage = (s: Session): Page => s.spec.pages[s.page]!

/** What a tap on a row of a list container runs: its onSelect actions and the {index, item}
 * variables they see. Null when the container is not a list, has no onSelect, or shows its
 * "(empty)" placeholder line (which is not an item). `drawnName` is the row text the glasses
 * reported; a list bound to state ignores it, because it shows ticks the stored text lacks. */
export function selectItem(
  s: Session,
  containerName: string,
  index: number,
  drawnName?: string,
): { actions: Action[]; extra: { index: number; item: string } } | null {
  const c = currentPage(s).containers.find(c => c.id === containerName && c.type === 'list')
  if (c?.type !== 'list' || !c.onSelect) return null
  if (isPlaceholder(c, s.state)) return null
  const stored = c.itemsFrom === undefined ? undefined : s.state[c.itemsFrom]
  const item = Array.isArray(stored) ? tickText(stored[index] ?? '') : (drawnName ?? c.items?.[index] ?? '')
  return { actions: c.onSelect, extra: { index, item } }
}

/** Real elapsed time for a page's countdown. The WebView can delay timers, so the host calls
 * this on a timer and gets the whole seconds that really passed; the remainder carries over. */
export class CountdownClock {
  private tracked: Page | null = null
  private lastTick = 0
  private carryMs = 0

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** `page` is the page being counted down; `running` is false when nothing is counting (not in
   * an app, or no countdown above 0). Not running, or a different page than last time, restarts
   * the baseline and returns 0. */
  elapsed(page: Page | null, running: boolean): number {
    if (!running || !page) {
      this.tracked = null
      return 0
    }
    const now = this.now()
    if (this.tracked !== page) {
      this.tracked = page
      this.lastTick = now
      this.carryMs = 0
      return 0
    }
    const elapsedMs = now - this.lastTick + this.carryMs
    const seconds = Math.floor(elapsedMs / 1000)
    if (seconds < 1) return 0
    this.lastTick = now
    this.carryMs = elapsedMs - seconds * 1000
    return seconds
  }

  /** Milliseconds counted towards the next whole second but not yet reported (0 when not tracking). */
  pendingMs(): number {
    return this.tracked ? this.now() - this.lastTick + this.carryMs : 0
  }
}

/** Where a running countdown ends on the wall clock. The app remembers it when the wearer leaves
 * the screen, so the true time can be shown on return. Runtime-internal: never part of the spec or state. */
export interface CountdownEnd {
  page: string
  key: string
  /** The seconds left when it was remembered; a different value on return means it was changed since. */
  left: number
  /** Wall clock, ms since the epoch. */
  endsAt: number
}

/** The end of the running countdown of the current page, or null when none is running.
 * `pendingMs` is the part of a second already elapsed but not yet taken off the state. */
export function countdownEnd(s: Session, wallNow: number, pendingMs = 0): CountdownEnd | null {
  const key = s.spec.pages[s.page]?.countdown?.key
  if (key === undefined) return null
  const left = Number(s.state[key])
  if (!(left > 0)) return null
  return { page: s.page, key, left, endsAt: wallNow + left * 1000 - pendingMs }
}

/** Brings a countdown up to date after time away: takes the real seconds off the state and, if it
 * ran out meanwhile, runs its `then` once (tickCountdown does that only on reaching 0 here, and the
 * state is 0 afterwards). Returns whether anything changed. A remembered end that no longer fits
 * (other page, other key, the value changed) is ignored. */
export async function resumeCountdown(s: Session, end: CountdownEnd, wallNow: number, io: Io): Promise<boolean> {
  const countdown = s.spec.pages[s.page]?.countdown
  if (!countdown || s.page !== end.page || countdown.key !== end.key) return false
  const left = Number(s.state[end.key])
  if (!(left > 0) || left !== end.left) return false
  const remaining = Math.min(left, Math.max(0, Math.ceil((end.endsAt - wallNow) / 1000)))
  return tickCountdown(s, left - remaining, io)
}

export function newSession(spec: AppSpec): Session {
  return { spec, page: spec.start, state: structuredClone(spec.state) }
}

export async function runActions(
  s: Session,
  actions: Action[] | undefined,
  io: Io,
  extra: Record<string, StateValue> = {},
): Promise<void> {
  for (const a of actions ?? []) {
    const vars = { ...s.state, ...extra }
    switch (a.do) {
      case 'set':
        // Capped so repeated sets like "{big}{big}" cannot grow state without limit; render does the real fitting.
        s.state[a.key] = typeof a.to === 'string' ? fill(a.to, vars).slice(0, LIMITS.pageChars) : a.to
        break
      case 'add':
        s.state[a.key] = Number(s.state[a.key] ?? 0) + a.by
        break
      case 'toggle':
        s.state[a.key] = !s.state[a.key]
        break
      case 'go':
        s.page = a.page
        break
      case 'ask_ai': {
        await remoteStep(s, a.into, '...', 'Could not get an answer', io, () => io.ask(fill(a.prompt, vars)))
        break
      }
      case 'call': {
        const args = Object.fromEntries(Object.entries(a.args ?? {}).map(([k, v]) => [k, fill(v, vars)]))
        if (a.confirm && !(await io.confirm(describe(a.connector, args)))) {
          if (a.into) s.state[a.into] = 'Cancelled'
          break
        }
        // A read connector fetches, it sends nothing, so its texts must not say "send".
        const reads = READ_CONNECTORS.includes(a.connector)
        await remoteStep(s, a.into, reads ? 'Loading...' : 'Sending...', reads ? 'Could not load' : 'Could not send', io, async () => (await io.call(a.connector, args)).text)
        break
      }
      case 'push': {
        const list = listOf(s, a.key)
        const text = fill(a.value, vars).trim().slice(0, LIMITS.listStateItemChars)
        if (text && list.length < LIMITS.listItems) s.state[a.key] = [...list, text]
        break
      }
      case 'tick': {
        const list = listOf(s, a.key)
        const i = Number(extra.index)
        if (Number.isInteger(i) && i >= 0 && i < list.length)
          s.state[a.key] = list.map((it, j) => (j !== i ? it : isTicked(it) ? tickText(it) : TICKED + it))
        break
      }
      case 'untick_all':
        s.state[a.key] = listOf(s, a.key).map(tickText)
        break
      case 'remove': {
        const list = listOf(s, a.key)
        const i = Number(extra.index)
        s.state[a.key] =
          a.which === 'all' ? [] : a.which === 'ticked' ? list.filter(it => !isTicked(it)) : list.filter((_, j) => j !== i)
        break
      }
      case 'listen': {
        const heard = (await io.listen(a.hint ?? 'Listening...')).trim()
        // Nothing heard: skip the rest of this list, so an empty item is never pushed.
        if (!heard) return
        s.state[a.into] = clip(heard)
        io.changed()
        break
      }
      case 'pick':
        s.state[a.into] = a.from[Math.min(a.from.length - 1, Math.floor(io.random() * a.from.length))]!
        break
    }
  }
}

/** Moves the page's countdown down by the whole seconds that passed. Returns whether anything
 * changed. `then` runs only when the countdown reaches 0 here, not when an action set it to 0. */
export async function tickCountdown(s: Session, elapsedSeconds: number, io: Io): Promise<boolean> {
  const countdown = s.spec.pages[s.page]?.countdown
  if (!countdown || elapsedSeconds < 1) return false
  const left = Number(s.state[countdown.key])
  if (!(left > 0)) return false
  const next = Math.max(0, left - elapsedSeconds)
  s.state[countdown.key] = next
  if (next === 0) await runActions(s, countdown.then, io)
  return true
}

function listOf(s: Session, key: string): string[] {
  const v = s.state[key]
  return Array.isArray(v) ? v : []
}

/** One remote step (ask or connector call) from waiting text to result or failure text. With no
 * `key` nothing is written and only the final redraw happens. A failure is rethrown so the caller
 * still reports it and the rest of the sequence stops. */
async function remoteStep(
  s: Session,
  key: string | undefined,
  waiting: string,
  failed: string,
  io: Io,
  step: () => Promise<string>,
): Promise<void> {
  if (key) {
    s.state[key] = waiting
    io.changed()
  }
  let text: string
  try {
    text = await step()
  } catch (e) {
    if (key) s.state[key] = failed
    io.changed()
    throw e
  }
  if (key) s.state[key] = clip(text)
  io.changed()
}

function clip(text: string): string {
  return text.length > MAX_REMOTE_TEXT ? text.slice(0, MAX_REMOTE_TEXT - 3) + '...' : text
}

function describe(connector: string, args: Record<string, string>): string {
  const what: Record<string, string> = {
    'telegram.send': 'Send to Telegram',
    'notion.append': 'Save to Notion',
    'telegram.remind': `Remind me on Telegram in ${args.minutes ?? '?'} min`,
  }
  const body = args.text ? `\n"${clip(args.text)}"` : ''
  return `${what[connector] ?? connector}?${body}`
}
