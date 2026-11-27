// Pairing Telegram at first use (no setup step, the "zero setup" promise). When a Telegram
// connector answers "not paired", the app screen pushes this screen instead of failing: it shows
// the bot's name and a short code, the wearer sends the code to the bot, and the screen polls the
// server until the chat is paired. Then it pops itself and the caller runs the same call again,
// still behind the confirm the wearer already tapped. A double tap gives up.

import type { Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { card, cached, TONE, type CardSpec } from '../host/card.ts'

/** Connectors that need this device's Telegram chat. */
export const TELEGRAM_CONNECTORS: readonly string[] = ['telegram.send', 'telegram.read', 'telegram.remind']

/** How often the screen asks the server, and when it fetches a fresh code (the server forgets a
 * code after 10 minutes). An object so tests can make it fast. */
export const TELEGRAM_TIMING = { pollMs: 2000, codeRefreshMs: 9 * 60 * 1000 }

type State =
  | { kind: 'asking' }
  | { kind: 'code'; code: string; bot: string; since: number }
  | { kind: 'failed'; message: string }

export function telegramView(state: State): CardSpec {
  const title = 'Connect Telegram'
  switch (state.kind) {
    case 'asking':
      return { title, body: [{ text: 'Getting a code...' }], footer: ['double-tap: cancel'] }
    case 'code':
      return {
        title,
        status: 'waiting',
        body: [{ text: `Send this code to @${state.bot}\nin Telegram:`, tone: TONE.dim }, { text: state.code }],
        footer: ['double-tap: cancel'],
      }
    case 'failed':
      return { title, body: [{ text: state.message }], footer: ['double-tap: back'] }
  }
}

/** The screen. `done(true)` once the chat is paired, `done(false)` when the wearer gives up or it is removed.
 * `done` is called exactly once, after the screen has left the stack. */
export function telegramScreen(host: Host, done: (paired: boolean) => void): Screen {
  let state: State = { kind: 'asking' }
  let timer: ReturnType<typeof setInterval> | undefined
  let finished = false
  let checking = false

  const show = (next: State) => {
    state = next
    if (host.nav.isTop(self)) host.nav.redraw()
  }

  function finish(paired: boolean) {
    if (finished) return
    finished = true
    if (timer) clearInterval(timer)
    timer = undefined
    if (host.nav.isTop(self)) host.nav.pop()
    done(paired)
  }

  async function newCode() {
    show({ kind: 'asking' })
    try {
      const { code, botUsername } = await host.api.telegram.pair()
      if (finished) return
      show({ kind: 'code', code, bot: botUsername, since: host.now() })
      // Typing a code read off the glasses is the hard part, so the phone shows it too.
      host.status(`Telegram: send the code ${code} to @${botUsername} in Telegram`)
    } catch (e) {
      if (finished) return
      show({ kind: 'failed', message: (e as Error).message })
      host.status(`Telegram pairing failed: ${(e as Error).message}`, true)
    }
  }

  async function poll() {
    if (finished || checking || state.kind !== 'code') return
    checking = true
    try {
      if (host.now() - state.since > TELEGRAM_TIMING.codeRefreshMs) return void (await newCode())
      const { paired } = await host.api.telegram.status()
      if (paired && !finished) {
        host.status('Telegram connected')
        finish(true)
      }
    } catch {
      // A missed poll is not an error the wearer needs to see: the next one tries again.
    } finally {
      checking = false
    }
  }

  // One page per state, so redraws of the same state reuse it.
  const draw = cached((s: State) => card(telegramView(s)))
  const self: Screen = {
    view: () => draw(state),
    on(input) {
      if (input.kind === 'double') finish(false)
    },
    enter() {
      if (finished || timer) return
      timer = setInterval(() => void poll(), TELEGRAM_TIMING.pollMs)
      if (state.kind === 'asking') void newCode()
    },
    leave(removed) {
      // Covered by something else: keep polling, the pairing can finish meanwhile.
      if (removed) finish(false)
    },
  }
  return self
}

/** Pushes the screen and resolves when it is done. */
export function connectTelegram(host: Host): Promise<boolean> {
  return new Promise(resolve => host.nav.push(telegramScreen(host, resolve)))
}
