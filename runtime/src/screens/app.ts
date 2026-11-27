// The screen of a running app. It owns its session, whether it is saved (`savedId`), the host menu,
// the action runner and the countdown timer. Other screens (a confirm, a recording, a notice) are
// pushed ON TOP of this same object and popped again, so a "Keep this app" is never lost.

import type { Action, StateValue } from '@appmaker/shared'
import { CountdownClock, countdownEnd, currentPage, resumeCountdown, runActions, selectItem, tickCountdown, type Io, type Session } from '../engine.ts'
import { hear } from '../host/hear.ts'
import { goHome, type Host } from '../host/context.ts'
import type { Screen } from '../host/screen.ts'
import { changeByVoice } from '../host/requests.ts'
import { effectiveHostMenu } from '../render.ts'
import { confirmScreen } from './confirm.ts'
import { heardScreen, isShortPhrase, MAX_RETRIES, tidyHeard, type HeardChoice } from './heard.ts'
import { connectTelegram, TELEGRAM_CONNECTORS } from './telegram.ts'
import { clip, noticeScreen } from './message.ts'

export interface AppScreen extends Screen {
  session: Session
  /** Set once the app is in the saved list (also by "Keep this app" while it runs). */
  savedId?: string
  /** The app was replaced by a changed version: leaving it must not write its old state over the new one. */
  retire(): void
}

const HOST_SAVED = ['Change by voice', 'Delete app']
const HOST_UNSAVED = ['Keep this app', 'Change by voice']

let screenCount = 0

export function appScreen(host: Host, session: Session, savedId?: string): AppScreen {
  let retired = false
  let timer: ReturnType<typeof setInterval> | undefined
  /** Counts running action sequences and countdown ticks, so the countdown never ticks in the middle of one. */
  let busy = 0
  /** Counts running action sequences only. A gesture or a menu pick while one is still waiting
   * (on the server, a confirm, the microphone) is ignored, so the actions never run twice at once. */
  let running = 0
  // It measures real elapsed time instead of trusting the interval, because the WebView can delay timers.
  const clock = new CountdownClock(() => host.now())

  /** Where its end time is remembered while the screen is away: by saved id, else per screen. */
  const awayKey = () => self.savedId ?? `screen:${awayToken}`
  const awayToken = ++screenCount

  const hostMenu = () => (self.savedId ? HOST_SAVED : HOST_UNSAVED)

  /** Keeps a state change of a saved app. Called after an action sequence, after a countdown's
   * `then` and when the app is removed from the stack, never on every tick. */
  function saveState() {
    if (self.savedId && host.apps.find(self.savedId)) host.apps.saveState(self.savedId, self.session.state)
  }

  const io: Io = {
    ask: prompt => host.api.ask(prompt),
    call: async (connector, args) => {
      const r = await host.api.call(connector, args)
      // Pairing at first use: a Telegram call from an unpaired device opens the pairing screen, then
      // runs again once, behind the confirm the wearer already tapped. Giving up reads "Cancelled".
      if (r.ok || r.code !== 'not_paired' || !TELEGRAM_CONNECTORS.includes(connector) || !host.nav.isTop(self)) return r
      if (!(await connectTelegram(host))) return { ok: false, text: 'Cancelled' }
      return host.api.call(connector, args)
    },
    changed: () => host.nav.redraw(),
    random: () => host.random(),
    listen: async hint => {
      if (!host.nav.isTop(self)) return ''
      for (let retries = 0; ; retries++) {
        const heard = await hear(host, hint, { holdToTalk: false })
        // The wearer left while the words were being worked out: nothing is added to a dead app.
        if ('stale' in heard) return ''
        // Back to this same app screen, whatever hear() left on top.
        if (!host.nav.isTop(self)) host.nav.popTo(self)
        if (!heard.ok) {
          // Inside an app the failure shows on the phone only; the engine skips the rest of the actions.
          if ('error' in heard) host.status(`Listening failed: ${(heard.error as Error).message}`, true)
          return ''
        }
        const text = tidyHeard(heard.text)
        if (!isShortPhrase(text) || retries >= MAX_RETRIES) return text
        // A short phrase is shown for a moment: one wrong word would land in the app unchecked.
        if (!host.nav.isTop(self)) return ''
        const choice = await new Promise<HeardChoice>(resolve => host.nav.push(heardScreen(host, text, resolve)))
        if (choice === 'gone') return ''
        if (choice === 'keep') return text
      }
    },
    confirm: question =>
      new Promise<boolean>(resolve => {
        if (!host.nav.isTop(self)) return resolve(false)
        host.nav.push(confirmScreen(host, question, resolve))
      }),
  }

  async function runInApp(actions: Action[] | undefined, extra?: Record<string, StateValue>) {
    busy++
    running++
    try {
      await runActions(self.session, actions, io, extra)
    } catch (e) {
      host.status(`Action failed: ${(e as Error).message}`, true)
    } finally {
      busy--
      running--
    }
    host.nav.redraw()
    if (actions?.length) saveState()
  }

  function tick() {
    const page = currentPage(self.session)
    const key = page.countdown?.key
    if (key === undefined || !(Number(self.session.state[key]) > 0)) {
      clock.elapsed(null, false)
      return
    }
    // While an action sequence runs the clock is not asked, so its baseline stays where it was.
    if (busy > 0) return
    const seconds = clock.elapsed(page, true)
    if (seconds < 1) return
    const reachedZero = seconds >= Number(self.session.state[key])
    busy++
    tickCountdown(self.session, seconds, io)
      .then(changed => {
        if (changed) host.nav.redraw()
        // Only when the countdown ended (its `then` ran), not on every tick.
        if (changed && reachedZero) saveState()
      })
      .catch(e => host.status(`Countdown failed: ${(e as Error).message}`, true))
      .finally(() => busy--)
  }

  /** On return: the seconds that passed while away come off the countdown, and its `then` runs once if it ran out. */
  function resumeAway() {
    const end = host.away.get(awayKey())
    if (!end) return
    host.away.delete(awayKey())
    busy++
    resumeCountdown(self.session, end, host.wall(), io)
      .then(changed => {
        if (!changed) return
        host.nav.redraw()
        saveState()
      })
      .catch(e => host.status(`Countdown failed: ${(e as Error).message}`, true))
      .finally(() => busy--)
  }

  function askDelete() {
    const id = self.savedId
    if (!id) return
    host.nav.push(
      noticeScreen(
        host,
        { title: 'Delete app?', body: [{ text: `Delete "${clip(self.session.spec.name, 30)}"?` }], footer: ['tap: delete', 'double-tap: keep'] },
        () => {
          host.apps.remove(id)
          host.status(`Deleted "${self.session.spec.name}"`)
          goHome(host)
        },
        () => host.nav.popTo(self),
      ),
    )
  }

  function keepThis() {
    if (self.savedId) return
    const saved = host.apps.keep(self.session.spec, self.session.state)
    self.savedId = saved.id
    self.session.spec = saved.spec
    host.status(`Kept "${saved.spec.name}"`)
    // The host menu changes to the saved variant on this redraw.
    host.nav.redraw()
  }

  /** The host's own menu items, after the app's. A label no longer offered is ignored. */
  function hostAction(label: string | undefined) {
    switch (label) {
      case 'Keep this app':
        return keepThis()
      case 'Change by voice':
        return void changeByVoice(host, self)
      case 'Delete app':
        return askDelete()
    }
  }

  const self: AppScreen = {
    kind: 'app',
    session,
    savedId,
    retire: () => void (retired = true),
    view: () => ({ page: currentPage(self.session), state: self.session.state, hostMenu: hostMenu() }),
    enter() {
      if (timer) return
      clock.elapsed(null, false) // a baseline from before it was covered would count that time
      resumeAway()
      timer = setInterval(tick, 250)
    },
    leave(removed) {
      if (timer) clearInterval(timer)
      timer = undefined
      // Remembered before the clock forgets its baseline, so the part of a second already gone counts.
      const end = retired ? null : countdownEnd(self.session, host.wall(), clock.pendingMs())
      if (end) host.away.set(awayKey(), end)
      clock.elapsed(null, false)
      // Saved when removed from the stack (home, exit), not when only covered by a confirm or a notice.
      if (removed && !retired) saveState()
    },
    on(input) {
      switch (input.kind) {
        case 'menu': {
          if (running > 0) return
          const page = currentPage(self.session)
          const own = page.menu?.length ?? 0
          if (input.id <= own) return void runInApp(page.menu?.[input.id - 1]?.do)
          return hostAction(effectiveHostMenu(page, hostMenu())[input.id - own - 1])
        }
        case 'double':
          return goHome(host) // leaving saves the state
        case 'tap':
        case 'swipe_up':
        case 'swipe_down': {
          if (running > 0) return
          const page = currentPage(self.session)
          const list = input.kind === 'tap' ? input.list : undefined
          if (list) {
            const c = page.containers.find(c => c.id === list.container && c.type === 'list')
            if (c?.type === 'list' && c.onSelect) {
              // Null for the "(empty)" placeholder line, which is not an item: the tap does nothing.
              const sel = selectItem(self.session, list.container, list.index, list.name)
              if (!sel) return
              return void runInApp(sel.actions, sel.extra)
            }
          }
          return void runInApp(page.on?.[input.kind])
        }
        // A long press belongs to the system's contextual menu here; audio and releases mean nothing.
      }
    },
  }
  return self
}
