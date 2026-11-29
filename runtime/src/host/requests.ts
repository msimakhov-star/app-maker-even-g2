// The flows that ask the server (or the wearer's voice) for an app and end on some screen:
// the app, a question, a notice. Written against Host and Nav, so no screen has to know how.

import type { AppSpec } from '@appmaker/shared'
import { newSession } from '../engine.ts'
import { appScreen, type AppScreen } from '../screens/app.ts'
import { busyScreen, clip, noticeScreen } from '../screens/message.ts'
import { TONE } from './card.ts'
import { questionScreen } from '../screens/question.ts'
import { migrateState } from '../store.ts'
import type { GenerateOutcome, Host } from './context.ts'
import { hear, missText, sttNotice, type Heard } from './hear.ts'
import { isSilencePhrase } from '../voice.ts'
import type { Screen } from './screen.ts'

/** What the wearer reads when making or changing an app fails. The wearer is not a developer, so the
 * server's own words (for example "generate failed: answer: not valid JSON") never reach the lens.
 * Status 0 (no answer) and 200 (a reply the glasses refused) carry messages api.ts wrote for the glasses. */
export function plainFailure(e: unknown): string {
  const status = (e as { status?: unknown } | null)?.status
  if (typeof status !== 'number') return 'Something went wrong. Try again.'
  if (status === 0 || status === 200) return clip((e as Error).message, 100)
  if (status === 401) return 'The glasses are not set up with the server. Restart App Maker.'
  if (status === 413) return 'That was too long. Say it shorter.'
  if (status === 422) return 'The app came out wrong. Try again, or say it another way.'
  if (status === 429) return 'The daily limit is reached. Try again tomorrow.'
  if (status >= 500) return 'The server had a problem. Try again in a moment.'
  return 'Something went wrong. Try again.'
}

/** An example is only tried out: it is not kept unless the wearer picks "Keep this app". */
function openUnsaved(host: Host, spec: AppSpec): AppScreen {
  host.status(`Running "${spec.name}"`)
  host.detail(spec)
  return appScreen(host, newSession(spec))
}

/** An app made by voice is kept before it opens, so it is still there tomorrow. */
function openCreated(host: Host, spec: AppSpec): AppScreen {
  const saved = host.apps.keep(spec)
  host.status(`Running "${saved.spec.name}"`)
  host.detail(saved.spec)
  return appScreen(host, newSession(saved.spec), saved.id)
}

/** Opens a saved app with its saved state. */
export function openSaved(host: Host, id: string): void {
  const app = host.apps.open(id)
  if (!app) return
  const session = newSession(app.spec)
  session.state = structuredClone(app.state)
  host.status(`Running "${app.spec.name}"`)
  host.detail(app.spec)
  host.nav.reset(appScreen(host, session, id))
}

/** Swaps the changed spec into the running app. State survives where its key and kind still match
 * and the wearer changed it (see migrateState).
 * The old app screen is retired, so leaving it never writes its old state over the new one. */
export function applyChange(host: Host, from: AppScreen, spec: AppSpec): AppScreen {
  const old = from.session
  const page = spec.pages[old.page] ? old.page : spec.start
  const existing = from.savedId ? host.apps.find(from.savedId) : undefined
  from.retire()
  if (!existing) {
    // An example (or an app deleted in the meantime) becomes a saved app.
    const state = migrateState(old.state, spec, old.spec.state)
    const saved = host.apps.keep(spec, state)
    host.status(`Changed and kept "${saved.spec.name}"`)
    host.reply('ok', `Changed. The glasses show "${saved.spec.name}".`)
    host.detail(saved.spec)
    return appScreen(host, { spec: saved.spec, page, state }, saved.id)
  }
  const replaced = host.apps.replace(existing, spec, old.state)
  host.status(`Changed "${replaced.spec.name}"`)
  host.reply('ok', `Changed. The glasses show "${replaced.spec.name}".`)
  host.detail(replaced.spec)
  return appScreen(host, { spec: replaced.spec, page, state: replaced.state }, replaced.id)
}

/** A result that is not an app. With `change` the app is still on the stack below, so the result
 * takes the place of the busy screen on top of it; otherwise the stack is just the result. */
const place = (host: Host, change: AppScreen | undefined, s: Screen) => (change ? host.nav.replace(s) : host.nav.reset(s))

/** Turns one server reply into the next screen. The first request and an answered
 * question both end here. `change` is the app being changed, when this is a change by voice. */
export function handleOutcome(host: Host, request: string, r: GenerateOutcome, answered: boolean, change?: AppScreen, unsaved = false): void {
  const back = change ? () => host.nav.popTo(change) : undefined
  switch (r.kind) {
    case 'spec':
      return host.nav.reset(change ? applyChange(host, change, r.spec) : unsaved ? openUnsaved(host, r.spec) : openCreated(host, r.spec))
    case 'cannot': {
      const reason = clip(r.reason, 160)
      host.status(`Cannot ${change ? 'change' : 'build'} that: ${r.reason}`, true)
      if (change) {
        // The closest app is for a new app; a change that cannot be done leaves the app as it is.
        host.reply('cannot', `Can't change that: ${r.reason}`)
        return place(host, change, noticeScreen(host, { title: "Can't change that", body: [{ text: reason }], footer: ['tap: back to your app'] }, back, back))
      }
      host.detail(r.closest ?? r.reason)
      const closest = r.closest
      if (!closest) return place(host, change, noticeScreen(host, { title: "Can't build that", body: [{ text: reason }], footer: ['tap: back'] }))
      return place(
        host,
        change,
        noticeScreen(
          host,
          {
            title: "Can't build that",
            body: [
              { text: reason, lines: 4, tone: TONE.dim },
              { text: `Closest I can make: "${clip(closest.name, 30)}"` },
            ],
            footer: ['tap: use the closest', 'double-tap: back'],
          },
          () =>
          host.nav.reset(unsaved ? openUnsaved(host, closest) : openCreated(host, closest)),
        ),
      )
    }
    case 'question':
      // The server allows one question per request. A second one is a server fault, not a loop.
      if (answered || r.options.length === 0) {
        host.status(`Unexpected question: ${r.question}`, true)
        const asked = [{ text: 'The server asked again.' }]
        if (change)
          return place(host, change, noticeScreen(host, { title: 'Could not change the app', body: asked, footer: ['tap: back to your app'] }, back, back))
        return place(host, change, noticeScreen(host, { title: 'Could not make the app', body: asked, footer: ['tap: back'] }))
      }
      host.status(`Question: ${r.question}`)
      host.reply('question', r.question, r.options)
      host.detail({ question: r.question, options: r.options })
      return place(host, change, questionScreen(host, request, r.question, r.options, { change, unsaved }))
  }
}

export interface RequestOptions {
  answer?: string
  change?: AppScreen
  /** True for the example list: those apps are tried out, not kept. */
  unsaved?: boolean
}

export async function openRequest(host: Host, request: string, { answer, change, unsaved = false }: RequestOptions = {}): Promise<void> {
  host.clearReply()
  // The heard words stay on screen (D21), so a mishearing shows before the app arrives. The wait is
  // the one moment the wearer reads anything, so it teaches the gesture nothing else on screen
  // explains (D28): the menu, where "Change by voice" and "Delete app" live.
  const words = { text: `"${clip(request, 120)}"`, lines: 3 }
  const tip = { text: 'Tip: in any app, tap then hold\nfor its menu, to change or delete it.', tone: TONE.dim }
  const busy = busyScreen(host, { title: `${change ? 'Changing' : 'Making'} your app`, body: change ? [words] : [words, tip] })
  if (!change) host.nav.reset(busy)
  else if (host.nav.isTop(change)) host.nav.push(busy)
  else host.nav.replace(busy)
  host.status(`Asking ${host.server} for "${request}"${answer === undefined ? '' : ` (answer: ${answer})`}...`)
  let replied = false
  try {
    const outcome = await host.api.generate(request, change?.session.spec, answer)
    // The wearer went home while the server was thinking: a late reply must not take over the screen.
    if (!host.nav.isTop(busy)) return
    replied = true
    handleOutcome(host, request, outcome, answer !== undefined, change, unsaved)
  } catch (e) {
    // Same for a late failure. A failure while handling a reply that arrived in time still shows.
    if (!replied && !host.nav.isTop(busy)) return
    const details = (e as { details?: unknown }).details
    // The technical words stay in the phone's detail panel; the lens and the status line get plain words.
    host.detail(details ?? String(e))
    const why = plainFailure(e)
    host.status(`Could not ${change ? 'change' : 'make'} the app: ${why}`, true)
    if (change) {
      host.reply('error', `Could not change the app: ${why}`)
      const back = () => host.nav.popTo(change)
      place(host, change, noticeScreen(host, { title: 'Could not change the app', body: [{ text: why }], footer: ['tap: back to your app'] }, back, back))
    } else {
      place(host, change, noticeScreen(host, { title: 'Could not make the app', body: [{ text: why }], footer: ['tap: back'] }))
    }
  }
}

/** Whisper's words for silence are not a request: the wearer gets the nothing-heard notice instead. */
const asRequest = (heard: Heard, holdToTalk: boolean): Heard =>
  heard.ok && isSilencePhrase(heard.text) ? { ok: false, notice: missText('silent', holdToTalk), screen: heard.screen } : heard

export async function createByVoice(host: Host): Promise<void> {
  const heard = asRequest(await hear(host, 'Say the app you want.', { holdToTalk: true }), true)
  if (heard.ok) return void openRequest(host, heard.text)
  if ('stale' in heard) return
  if ('error' in heard) {
    host.status(sttNotice(heard.error), true)
    return host.nav.reset(noticeScreen(host, { title: 'Voice', body: [{ text: sttNotice(heard.error) }], footer: ['tap: back'] }))
  }
  host.nav.reset(noticeScreen(host, { title: 'Voice', body: [{ text: heard.notice }], footer: ['tap: back'] }))
}

export async function changeByVoice(host: Host, app: AppScreen): Promise<void> {
  const heard = asRequest(await hear(host, 'Say the change.', { holdToTalk: false }), false)
  if (heard.ok) return openRequest(host, heard.text, { change: app })
  if ('stale' in heard) return
  if ('error' in heard) {
    host.status(sttNotice(heard.error), true)
    const back = () => host.nav.popTo(app)
    return place(host, app, noticeScreen(host, { title: 'Voice', body: [{ text: sttNotice(heard.error) }], footer: ['tap: back to your app'] }, back, back))
  }
  // Nothing heard: the same notice as when making an app, then back to the app (hear() already wrote the numbers).
  const notice = heard.notice
  host.status(notice)
  const back = () => host.nav.popTo(app)
  place(host, app, noticeScreen(host, `${notice}\n\nTap: back to your app`, back, back))
}
