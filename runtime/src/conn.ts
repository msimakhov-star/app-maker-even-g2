// What the status pill on the phone page shows. Pure, so it is tested without a DOM.
// The icon must never say "ok" while the words say something failed (the old dot did).

export type ServerState = 'unknown' | 'ok' | 'down' | 'error'
export type ConnState = 'ok' | 'wait' | 'bad'

export interface ConnView {
  state: ConnState
  /** Bold first word(s) of the pill. */
  title: string
  /** Quieter rest of the line, without the leading "·". */
  sub: string
}

const MAX_PLAIN = 80
// Text a wearer cannot act on: URLs, camelCase API names, stack-ish words.
const TECHNICAL = /https?:\/\/|[a-z][A-Z]|\b(Error|Exception|undefined|null|NaN)\b|\{|\}/
// Failures of the glasses bridge or its drawing calls.
const GLASSES = /container|bridge|rebuild|audioControl/i

/** A short plain sentence for an error. The raw text stays in Details. */
export function plainError(text: string): string {
  const t = text.trim()
  if (GLASSES.test(t)) return 'the glasses did not respond'
  if (!TECHNICAL.test(t) && t.length <= MAX_PLAIN) return t
  const head = t.split(':')[0]?.trim() ?? ''
  if (head && head !== t && !TECHNICAL.test(head) && head.length <= 40) return head
  return 'something went wrong, see details'
}

/**
 * @param text the last status text, or null before anything was reported
 * @param isError whether that text reports a failure
 * @param server the last /health result
 */
export function connView(text: string | null, isError: boolean, server: ServerState): ConnView {
  if (server === 'down') return { state: 'bad', title: 'Problem', sub: "can't reach App Maker" }
  if (server === 'error') return { state: 'bad', title: 'Problem', sub: 'App Maker is having trouble' }
  if (text !== null && isError) return { state: 'bad', title: 'Problem', sub: plainError(text) }
  if (text === null || server === 'unknown') return { state: 'wait', title: 'Starting…', sub: 'finding your glasses' }
  const t = text.trim()
  if (/^asking\b/i.test(t)) return { state: 'wait', title: 'Working…', sub: 'asking App Maker' }
  // The startup line carries the server URL, which belongs in Details. Other news is shown as it is
  // (a Telegram pairing code, an app name such as "ToDo").
  if (/^ready\b/i.test(t)) return { state: 'ok', title: 'Ready', sub: 'connected' }
  // The first word names the state, so "Ready · Running ..." never contradicts itself.
  const running = /^running\s+"(.+)"$/i.exec(t)
  if (running) return { state: 'ok', title: 'Running', sub: running[1]! }
  return { state: 'ok', title: 'Ready', sub: t }
}

/** The Telegram pairing code in a status line (screens/telegram.ts writes it), or null. The page
 * shows it large, because typing a code read off the glasses is the hard part. */
export function pairingCode(text: string | null): { code: string; bot: string } | null {
  const m = /^Telegram: send the code (\S+) to @(\S+) in Telegram/.exec(text ?? '')
  return m ? { code: m[1]!, bot: m[2]! } : null
}
