// Runs a generated app: holds its state and current page, and executes actions.
// Pure apart from the injected Io, so it is tested without glasses or server.

import { fill, type Action, type AppSpec, type StateValue } from '@appmaker/shared'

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
  /** Called after each remote step so the glasses can redraw mid-sequence. */
  changed(): void
}

/** Longest text we store from the server, so a page stays inside the display limits. */
const MAX_REMOTE_TEXT = 200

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
        s.state[a.key] = typeof a.to === 'string' ? fill(a.to, vars) : a.to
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
        s.state[a.into] = '...'
        io.changed()
        s.state[a.into] = clip(await io.ask(fill(a.prompt, vars)))
        io.changed()
        break
      }
      case 'call': {
        const args = Object.fromEntries(Object.entries(a.args ?? {}).map(([k, v]) => [k, fill(v, vars)]))
        if (a.confirm && !(await io.confirm(describe(a.connector, args)))) {
          if (a.into) s.state[a.into] = 'Cancelled'
          break
        }
        const result = await io.call(a.connector, args)
        if (a.into) s.state[a.into] = clip(result.text)
        io.changed()
        break
      }
    }
  }
}

function clip(text: string): string {
  return text.length > MAX_REMOTE_TEXT ? text.slice(0, MAX_REMOTE_TEXT - 3) + '...' : text
}

function describe(connector: string, args: Record<string, string>): string {
  const what: Record<string, string> = {
    'telegram.send': 'Send to Telegram',
    'notion.append': 'Save to Notion',
  }
  const body = args.text ? `\n"${args.text}"` : ''
  return `${what[connector] ?? connector}?${body}`
}
