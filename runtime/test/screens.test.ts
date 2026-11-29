// The host screens, one test per row of the behaviour table (and per extra behaviour) that needs no
// microphone, driven through a fake Host: a real Nav, fake server calls, a fake microphone.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { AppSpec } from '@appmaker/shared'
import type { Input } from '../src/host/input.ts'
import { DEMO_REQUESTS } from '../src/screens/examples.ts'
import type { AppScreen } from '../src/screens/app.ts'
import { noticeScreen } from '../src/screens/message.ts'
import { busyScreen } from '../src/screens/message.ts'
import { CONFIRM_GRACE_MS, confirmScreen } from '../src/screens/confirm.ts'
import { deferred, example, fakeHost, tap, type Fake } from './fake-host.ts'

const make = (t: TestContext, opts: Parameters<typeof fakeHost>[0] = {}): Fake => {
  const f = fakeHost(opts)
  t.after(() => f.done())
  return f
}

/** Opens an example app the way the wearer does: home, tap, tap a row. */
async function openExample(f: Fake, spec: AppSpec): Promise<AppScreen> {
  f.generate.answer = async () => ({ kind: 'spec', spec })
  f.send(tap())
  f.send(tap(0, 'requests'))
  await f.settle()
  return f.host.nav.top as AppScreen
}

/** Opens the saved app in row 0 of My apps. */
function openSavedApp(f: Fake): AppScreen {
  f.send(tap())
  f.send(tap(0, 'mine'))
  return f.host.nav.top as AppScreen
}

const pushUps = () => example('push-ups')
const shopping = () => example('shopping-list')
const stateOf = (app: AppScreen) => app.session.state

// ---- home -------------------------------------------------------------------------

test('home tap with nothing saved shows the example list', t => {
  const f = make(t)
  f.send(tap())
  assert.match(f.topText(), /^Example apps\n/)
})

test('home tap with saved apps shows My apps, most recent first, and a last row for the examples', t => {
  const f = make(t, { saved: [pushUps(), shopping()] })
  f.send(tap())
  assert.match(f.topText(), /^My apps\n/)
  const list = f.host.nav.top.view().page.containers.find(c => c.type === 'list')
  assert.deepEqual(list?.type === 'list' ? list.items : [], ['Shopping list', 'Push-ups', 'Example apps'])
})

test('home double tap calls the exit dialog', t => {
  const f = make(t)
  f.send({ kind: 'double' })
  assert.equal(f.exits.count, 1)
})

test('home shows how many apps are saved, as a fresh screen each time', t => {
  const f = make(t, { saved: [pushUps()] })
  const first = f.host.home()
  assert.notEqual(first, f.host.home())
  const text = first.view().page.containers.map(c => (c.type === 'text' ? c.text : '')).join('\n')
  assert.match(text, /1 app\n/)
  assert.match(text, /tap: my apps/)
})

test('home ignores a swipe, a menu pick and a long release', t => {
  const f = make(t)
  const home = f.host.nav.top
  for (const input of [{ kind: 'swipe_up' }, { kind: 'swipe_down' }, { kind: 'menu', id: 1 }, { kind: 'long_release' }] as const) f.send(input)
  assert.equal(f.host.nav.top, home)
})

test('home long press with the dev hook creates an app by voice and keeps it', async t => {
  const f = make(t, { fakeHeard: 'Count my push-ups' })
  f.send({ kind: 'long_press' })
  await f.settle()
  assert.equal(f.generateCalls[0]?.request, 'Count my push-ups')
  assert.equal(f.host.apps.list().length, 1)
  assert.ok((f.host.nav.top as AppScreen).savedId)
  assert.ok(f.statuses.some(s => s.startsWith('Asking fake-server for "Count my push-ups"')))
  assert.ok(f.statuses.some(s => s.startsWith('Running "')))
})

test("home long press: Whisper's \"Thank you.\" for silence is not a request", async t => {
  const f = make(t, { fakeHeard: ' Thank you. ' })
  f.send({ kind: 'long_press' })
  await f.settle()
  assert.equal(f.generateCalls.length, 0)
  assert.equal(f.host.apps.list().length, 0)
  assert.equal(f.host.nav.top.kind, 'notice')
})

// ---- My apps ----------------------------------------------------------------------

test('My apps: a row opens that saved app with its saved state', t => {
  const f = make(t)
  f.host.apps.keep(pushUps(), { count: 5, status: '' })
  const app = openSavedApp(f)
  assert.equal(stateOf(app).count, 5)
  assert.ok(app.savedId)
  assert.ok(f.statuses.includes('Running "Push-ups"'))
})

test('My apps: the last row opens the example list', t => {
  const f = make(t, { saved: [pushUps()] })
  f.send(tap())
  f.send(tap(1, 'mine'))
  assert.match(f.topText(), /^Example apps\n/)
})

test('My apps: a row that does not exist opens the example list', t => {
  const f = make(t, { saved: [pushUps()] })
  f.send(tap())
  f.send(tap(99, 'mine'))
  assert.match(f.topText(), /^Example apps\n/)
})

test('My apps and the example list: double tap goes home', t => {
  const f = make(t, { saved: [pushUps()] })
  f.send(tap())
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
  f.host.apps.remove(f.host.apps.list()[0]!.id)
  f.send(tap())
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
})

// ---- examples ---------------------------------------------------------------------

test('example list: a row asks the server for that request and opens an app that is not saved', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  assert.equal(f.generateCalls[0]?.request, DEMO_REQUESTS[0])
  assert.equal(app.savedId, undefined)
  assert.equal(f.host.apps.list().length, 0)
})

test('example list: row 3 asks for the fourth request, an unknown row falls back to the first', async t => {
  const f = make(t)
  f.send(tap())
  f.send(tap(3, 'requests'))
  await f.settle()
  assert.equal(f.generateCalls[0]?.request, DEMO_REQUESTS[3])
  f.send({ kind: 'double' })
  f.send(tap())
  f.send(tap(99, 'requests'))
  await f.settle()
  assert.equal(f.generateCalls[1]?.request, DEMO_REQUESTS[0])
})

// ---- busy and notice ---------------------------------------------------------------

test('busy: only a double tap does anything, and it goes home', async t => {
  const f = make(t)
  const slow = deferred<never>()
  f.generate.answer = () => slow.promise
  f.send(tap())
  f.send(tap(0, 'requests'))
  const busy = f.host.nav.top
  assert.match(f.topText(), /Making your app/)
  for (const input of [tap(), { kind: 'swipe_up' }, { kind: 'swipe_down' }, { kind: 'long_press' }] as const) f.send(input)
  assert.equal(f.host.nav.top, busy)
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
})

test('notice: tap runs onTap, or goes home without one', t => {
  const f = make(t)
  let tapped = 0
  f.host.nav.reset(noticeScreen(f.host, 'hello', () => void tapped++))
  f.send(tap())
  assert.equal(tapped, 1)
  f.host.nav.reset(noticeScreen(f.host, 'hello'))
  f.send(tap())
  assert.match(f.topText(), /^App Maker\n/)
})

test('notice: double tap runs onBack, or goes home without one', t => {
  const f = make(t)
  let backed = 0
  f.host.nav.reset(noticeScreen(f.host, 'hello', undefined, () => void backed++))
  f.send({ kind: 'double' })
  assert.equal(backed, 1)
  f.host.nav.reset(noticeScreen(f.host, 'hello'))
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
})

test('notice: a swipe does nothing', t => {
  const f = make(t)
  const n = noticeScreen(f.host, 'hello')
  f.host.nav.reset(n)
  f.send({ kind: 'swipe_up' })
  assert.ok(f.host.nav.isTop(n))
})

test('a refusal with a closest app: tap opens it unsaved from the example list', async t => {
  const f = make(t)
  f.generate.answer = async () => ({ kind: 'cannot', reason: 'no camera', closest: pushUps() })
  f.send(tap())
  f.send(tap(0, 'requests'))
  await f.settle()
  assert.match(f.topText(), /Can't build that/)
  f.send(tap())
  assert.equal((f.host.nav.top as AppScreen).savedId, undefined)
  assert.equal(f.host.apps.list().length, 0)
})

test('a refusal with a closest app: from voice the closest app is kept', async t => {
  const f = make(t, { fakeHeard: 'photograph my fridge' })
  f.generate.answer = async () => ({ kind: 'cannot', reason: 'no camera', closest: pushUps() })
  f.send({ kind: 'long_press' })
  await f.settle()
  f.send(tap())
  assert.ok((f.host.nav.top as AppScreen).savedId)
  assert.equal(f.host.apps.list().length, 1)
})

test('a failed request shows a notice, and a tap goes home', async t => {
  const f = make(t)
  f.generate.answer = async () => {
    throw new Error('boom')
  }
  f.send(tap())
  f.send(tap(0, 'requests'))
  await f.settle()
  assert.match(f.topText(), /Could not make the app/)
  assert.ok(f.statuses.some(s => s.startsWith('ERROR Could not make the app: Something went wrong. Try again.')))
  f.send(tap())
  assert.match(f.topText(), /^App Maker\n/)
})

// ---- question ---------------------------------------------------------------------

test('question: a tap on option i asks the server again with that answer', async t => {
  const f = make(t)
  f.generate.answer = async () => ({ kind: 'question', question: 'Which one?', options: ['Red', 'Blue'] })
  f.send(tap())
  f.send(tap(0, 'requests'))
  await f.settle()
  assert.match(f.topText(), /\nWhich one\?\n/)
  f.generate.answer = async () => ({ kind: 'spec', spec: pushUps() })
  f.send(tap(1, 'options'))
  await f.settle()
  assert.equal(f.generateCalls[1]?.answer, 'Blue')
  assert.equal(f.generateCalls[1]?.request, DEMO_REQUESTS[0])
  assert.ok((f.host.nav.top as AppScreen).session)
})

test('question: a double tap goes home when it did not come from a change', async t => {
  const f = make(t)
  f.generate.answer = async () => ({ kind: 'question', question: 'Which one?', options: ['Red', 'Blue'] })
  f.send(tap())
  f.send(tap(0, 'requests'))
  await f.settle()
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
})

test('question from "Change by voice": a double tap returns to the same app', async t => {
  const f = make(t, { fakeHeard: 'make it red' })
  const app = await openExample(f, pushUps())
  f.generate.answer = async () => ({ kind: 'question', question: 'Which red?', options: ['Dark', 'Light'] })
  f.send({ kind: 'menu', id: 3 }) // Change by voice
  await f.settle()
  assert.match(f.topText(), /\nWhich red\?\n/)
  assert.equal(f.generateCalls.at(-1)?.current, app.session.spec)
  f.send({ kind: 'double' })
  assert.equal(f.host.nav.top, app)
})

// ---- the app screen ---------------------------------------------------------------

test('app: tap and the swipes run the page actions', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  // Real inputs are separate events, so each one gets to finish before the next arrives.
  f.send(tap())
  await f.settle()
  f.send(tap())
  await f.settle()
  assert.equal(stateOf(app).count, 2)
  f.send({ kind: 'swipe_down' })
  await f.settle()
  assert.equal(stateOf(app).count, 0)
  f.send({ kind: 'swipe_up' }) // the page has no swipe_up: nothing happens
  await f.settle()
  assert.equal(stateOf(app).count, 0)
})

test('app: a list tap runs onSelect with the row, ticking the stored item', async t => {
  const f = make(t)
  const spec = shopping()
  spec.state = { ...spec.state, items: ['milk', 'eggs'] }
  const app = await openExample(f, spec)
  f.send(tap(1, 'list', '[ ] eggs'))
  await f.settle()
  assert.match(String((stateOf(app).items as string[])[1]), /eggs$/)
  assert.notEqual((stateOf(app).items as string[])[1], 'eggs')
  assert.equal((stateOf(app).items as string[])[0], 'milk')
})

test('app: onSelect sees the index and the item without its tick prefix', async t => {
  const f = make(t)
  const spec = shopping()
  spec.state = { ...spec.state, items: ['milk', 'eggs'], heard: '' }
  const list = spec.pages.main!.containers[1] as { onSelect: unknown }
  list.onSelect = [{ do: 'set', key: 'heard', to: '{index}:{item}' }]
  const app = await openExample(f, spec)
  f.send(tap(1, 'list', '[ ] eggs'))
  await f.settle()
  assert.equal(stateOf(app).heard, '1:eggs')
})

test('app: the "(empty)" placeholder row of a bound list does nothing', async t => {
  const f = make(t)
  const spec = shopping()
  const list = spec.pages.main!.containers[1] as { onSelect: unknown }
  list.onSelect = [{ do: 'push', key: 'items', value: 'added' }]
  const app = await openExample(f, spec)
  f.send(tap(0, 'list', '(empty)'))
  await f.settle()
  assert.deepEqual(stateOf(app).items, [])
})

test('app: a list tap on a list without onSelect falls through to the page tap action', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  f.send(tap(0, 'nope', 'x'))
  await f.settle()
  assert.equal(stateOf(app).count, 1)
})

test('app: a menu pick on the page own item runs it', async t => {
  const f = make(t)
  const spec = shopping()
  spec.state = { ...spec.state, items: ['a', 'b'] }
  const app = await openExample(f, spec)
  f.send({ kind: 'menu', id: 3 }) // Clear all
  await f.settle()
  assert.deepEqual(stateOf(app).items, [])
})

test('app: a menu pick after the page items runs the host item ("Keep this app" for an unsaved app)', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  assert.deepEqual(f.host.nav.top.view().hostMenu, ['Keep this app', 'Change by voice'])
  f.send({ kind: 'menu', id: 2 })
  assert.ok(app.savedId)
  assert.equal(f.host.apps.list().length, 1)
  assert.ok(f.statuses.includes('Kept "Push-ups"'))
  assert.deepEqual(f.host.nav.top.view().hostMenu, ['Change by voice', 'Delete app'])
})

test('app: a menu pick past the end of the menu is ignored', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  f.send({ kind: 'menu', id: 9 })
  await f.settle()
  assert.ok(f.host.nav.isTop(app))
})

test('app: "Keep this app", then a confirm, returns to the same app object and its savedId', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  f.send({ kind: 'menu', id: 2 }) // Keep this app
  const id = app.savedId
  assert.ok(id)
  f.send({ kind: 'menu', id: 1 }) // Save to Notion, which asks to confirm
  await f.settle()
  assert.match(f.topText(), /Save to Notion/)
  assert.notEqual(f.host.nav.top, app)
  await f.clock.advance(CONFIRM_GRACE_MS)
  f.send(tap()) // yes
  await f.settle()
  assert.equal(f.host.nav.top, app)
  assert.equal(app.savedId, id)
  assert.equal(f.callCalls.length, 1)
})

test('app: "Change by voice" with a successful change comes back as the changed app, saved', async t => {
  const f = make(t, { fakeHeard: 'add a note' })
  f.host.apps.keep(pushUps(), { count: 4, status: '' })
  const app = openSavedApp(f)
  const changed = { ...pushUps(), name: 'Push-ups plus' }
  f.generate.answer = async () => ({ kind: 'spec', spec: changed })
  f.send({ kind: 'menu', id: 2 }) // Change by voice (saved menu: Change by voice, Delete app)
  await f.settle()
  const next = f.host.nav.top as AppScreen
  assert.notEqual(next, app)
  assert.equal(next.savedId, app.savedId)
  assert.equal(next.session.spec.name, 'Push-ups plus')
  assert.equal(stateOf(next).count, 4)
  assert.equal(f.host.apps.list().length, 1)
})

test('app: a change that cannot be done returns to the same app on a tap', async t => {
  const f = make(t, { fakeHeard: 'fly' })
  const app = await openExample(f, pushUps())
  f.generate.answer = async () => ({ kind: 'cannot', reason: 'cannot fly' })
  f.send({ kind: 'menu', id: 3 })
  await f.settle()
  assert.match(f.topText(), /Can't change that/)
  f.send(tap())
  assert.equal(f.host.nav.top, app)
})

test('app: "Delete app" asks first; a double tap keeps the app, a tap deletes it and goes home', async t => {
  const f = make(t)
  f.host.apps.keep(pushUps())
  const app = openSavedApp(f)
  f.send({ kind: 'menu', id: 3 }) // Delete app
  assert.match(f.topText(), /Delete "Push-ups"\?/)
  f.send({ kind: 'double' })
  assert.equal(f.host.nav.top, app)
  f.send({ kind: 'menu', id: 3 })
  f.send(tap())
  assert.match(f.topText(), /^App Maker\n/)
  assert.equal(f.host.apps.list().length, 0)
  assert.ok(f.statuses.includes('Deleted "Push-ups"'))
})

test('app: double tap saves the state of a saved app, then goes home', async t => {
  const f = make(t)
  f.host.apps.keep(pushUps())
  const app = openSavedApp(f)
  f.send(tap())
  await f.settle()
  stateOf(app).count = 7
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
  assert.equal(f.host.apps.find(app.savedId!)?.state.count, 7)
})

test('app: double tap on an unsaved example saves nothing', async t => {
  const f = make(t)
  await openExample(f, pushUps())
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
  assert.equal(f.host.apps.list().length, 0)
})

test('app: a long press is ignored', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  f.send({ kind: 'long_press' })
  f.send({ kind: 'long_release' })
  await f.settle()
  assert.ok(f.host.nav.isTop(app))
  assert.equal(stateOf(app).count, 0)
})

test('app: state is written after an action sequence, but not when the action list is empty', async t => {
  const f = make(t)
  f.host.apps.keep(pushUps())
  const app = openSavedApp(f)
  const opened = f.host.apps.find(app.savedId!)!.openedAt
  f.send({ kind: 'swipe_up' }) // no actions on this gesture
  await f.settle()
  assert.equal(f.host.apps.find(app.savedId!)!.openedAt, opened)
  f.send(tap())
  await f.settle()
  assert.ok(f.host.apps.find(app.savedId!)!.openedAt > opened)
  assert.equal(f.host.apps.find(app.savedId!)!.state.count, 1)
})

// ---- confirm ----------------------------------------------------------------------

const confirmOver = async (f: Fake) => {
  const app = await openExample(f, pushUps())
  const answers: boolean[] = []
  f.host.nav.push(confirmScreen(f.host, 'Sure?', yes => void answers.push(yes)))
  await f.clock.advance(CONFIRM_GRACE_MS) // a tap before this is ignored
  return { app, answers }
}

test('confirm: tap is yes and the app is back on top', async t => {
  const f = make(t)
  const { app, answers } = await confirmOver(f)
  f.send(tap())
  assert.deepEqual(answers, [true])
  assert.equal(f.host.nav.top, app)
})

test('confirm: a swipe or a double tap is no', async t => {
  for (const input of [{ kind: 'swipe_up' }, { kind: 'swipe_down' }, { kind: 'double' }] as const) {
    const f = make(t)
    const { app, answers } = await confirmOver(f)
    f.send(input)
    assert.deepEqual(answers, [false], input.kind)
    assert.equal(f.host.nav.top, app)
  }
})

test('confirm: a list tap counts as a plain tap; a long press, a menu pick and audio are ignored', async t => {
  const f = make(t)
  const { answers } = await confirmOver(f)
  for (const input of [{ kind: 'long_press' }, { kind: 'long_release' }, { kind: 'menu', id: 1 }, { kind: 'audio', pcm: new Uint8Array(2) }] as const) f.send(input)
  assert.deepEqual(answers, [])
  f.send(tap(0, 'x', 'row'))
  assert.deepEqual(answers, [true])
})

// ---- recording (needs the fake microphone) -----------------------------------------

/** One second of loud 16 kHz audio: enough to count as speech. */
const speech = (): Input => {
  const view = new DataView(new ArrayBuffer(16000 * 2))
  for (let i = 0; i < 16000; i++) view.setInt16(i * 2, 2000, true)
  return { kind: 'audio', pcm: new Uint8Array(view.buffer) }
}

test('recording by voice: audio then a release sends the words to the server and opens the app', async t => {
  const f = make(t)
  f.send({ kind: 'long_press' })
  await f.settle()
  assert.match(f.topText(), /One moment/)
  assert.deepEqual(f.micLog, ['start'])
  f.send(speech())
  assert.match(f.topText(), /Listening/)
  f.send({ kind: 'long_release' })
  await f.settle()
  assert.deepEqual(f.micLog, ['start', 'stop'])
  assert.equal(f.generateCalls[0]?.request, 'Count my push-ups')
  assert.ok((f.host.nav.top as AppScreen).savedId)
})

test('recording: a double tap cancels with a notice, and the microphone is closed', async t => {
  const f = make(t)
  f.send({ kind: 'long_press' })
  await f.settle()
  f.send({ kind: 'double' })
  await f.settle()
  assert.deepEqual(f.micLog, ['start', 'stop'])
  assert.match(f.topText(), /Cancelled/)
})

test('recording: a release does nothing in tap-to-finish mode, a tap ends it', async t => {
  const f = make(t)
  await openExample(f, shopping())
  f.send({ kind: 'menu', id: 1 }) // Add by voice: tap to finish
  await f.settle()
  f.send(speech())
  f.send({ kind: 'long_release' })
  await f.settle()
  assert.deepEqual(f.micLog, ['start'])
  f.send(tap())
  await f.settle()
  assert.deepEqual(f.micLog, ['start', 'stop'])
})

test('app: "Change by voice" with nothing heard shows the notice, then a tap returns to the same app (#89)', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  const generated = f.generateCalls.length
  f.send({ kind: 'menu', id: 3 }) // Change by voice
  await f.settle()
  f.send(tap()) // ends the recording with no audio
  await f.settle()
  assert.deepEqual(f.micLog, ['start', 'stop'])
  assert.match(f.topText(), /Didn't hear anything\. Tap, speak, then tap\./)
  assert.equal(f.generateCalls.length, generated)
  f.send(tap())
  assert.equal(f.host.nav.top, app)
})

test('app: the nothing-heard notice of "Change by voice" also goes back on a double tap', async t => {
  const f = make(t)
  const app = await openExample(f, pushUps())
  f.send({ kind: 'menu', id: 3 })
  await f.settle()
  f.send(tap())
  await f.settle()
  f.send({ kind: 'double' })
  assert.equal(f.host.nav.top, app)
})

// ---- stage D: the four bugs of the old structure -----------------------------------

test('D1: a late reply from the server does not take over the screen or save an app', async t => {
  const f = make(t, { fakeHeard: 'Count my push-ups' })
  const slow = deferred<{ kind: 'spec'; spec: AppSpec }>()
  f.generate.answer = () => slow.promise
  f.send({ kind: 'long_press' })
  await f.settle()
  assert.match(f.topText(), /Making your app/)
  f.send({ kind: 'double' }) // the wearer gives up and goes home
  slow.resolve({ kind: 'spec', spec: pushUps() })
  await f.settle()
  assert.match(f.topText(), /^App Maker\n/)
  assert.equal(f.host.apps.list().length, 0)
})

test('D1: a late reply to a change does not take over the screen either', async t => {
  const f = make(t, { fakeHeard: 'add a note' })
  await openExample(f, pushUps())
  const slow = deferred<{ kind: 'spec'; spec: AppSpec }>()
  f.generate.answer = () => slow.promise
  f.send({ kind: 'menu', id: 3 }) // Change by voice
  await f.settle()
  f.send({ kind: 'double' })
  slow.resolve({ kind: 'spec', spec: { ...pushUps(), name: 'Other' } })
  await f.settle()
  assert.match(f.topText(), /^App Maker\n/)
  assert.equal(f.host.apps.list().length, 0)
})

test('D1: a late speech to text reply does not take over the screen', async t => {
  const f = make(t)
  const slow = deferred<string>()
  f.stt.answer = () => slow.promise
  f.send({ kind: 'long_press' })
  await f.settle()
  f.send(speech())
  f.send({ kind: 'long_release' })
  await f.settle()
  assert.match(f.topText(), /Working out/)
  f.send({ kind: 'double' })
  slow.resolve('Count my push-ups')
  await f.settle()
  assert.equal(f.generateCalls.length, 0)
  assert.match(f.topText(), /^App Maker\n/)
  assert.equal(f.host.apps.list().length, 0)
})

test('D1: a late speech to text reply inside an app adds nothing and does not change the screen', async t => {
  const f = make(t)
  const app = await openExample(f, shopping())
  const slow = deferred<string>()
  f.stt.answer = () => slow.promise
  f.send({ kind: 'menu', id: 1 }) // Add by voice
  await f.settle()
  f.send(speech())
  f.send(tap())
  await f.settle()
  f.send({ kind: 'double' })
  slow.resolve('oat milk')
  await f.settle()
  assert.match(f.topText(), /^App Maker\n/)
  assert.deepEqual(stateOf(app).items, [])
})

test('D3: a second tap during a slow action does not start the actions again', async t => {
  const f = make(t)
  const spec = pushUps()
  spec.pages.main!.on = { tap: [{ do: 'add', key: 'count', by: 1 }, { do: 'ask_ai', prompt: 'hi', into: 'status' }] }
  const app = await openExample(f, spec)
  const slow = deferred<string>()
  f.ask.answer = () => slow.promise
  f.send(tap())
  f.send(tap())
  f.send({ kind: 'menu', id: 1 }) // a menu pick is ignored too
  await f.settle()
  assert.equal(f.askCalls.length, 1)
  assert.equal(stateOf(app).count, 1)
  slow.resolve('done')
  await f.settle()
  f.ask.answer = async () => 'again'
  f.send(tap())
  await f.settle()
  assert.equal(stateOf(app).count, 2)
})

test('D3: a double tap still goes home during a slow action', async t => {
  const f = make(t)
  const spec = pushUps()
  spec.pages.main!.on = { tap: [{ do: 'ask_ai', prompt: 'hi', into: 'status' }] }
  await openExample(f, spec)
  f.ask.answer = () => new Promise<string>(() => {})
  f.send(tap())
  f.send({ kind: 'double' })
  assert.match(f.topText(), /^App Maker\n/)
})

test('D4: an exit during a recording stops the microphone', async t => {
  const f = make(t)
  f.send({ kind: 'long_press' })
  await f.settle()
  assert.deepEqual(f.micLog, ['start'])
  f.host.nav.leaveAll() // what main.ts does on SYSTEM_EXIT or ABNORMAL_EXIT
  await f.settle()
  assert.deepEqual(f.micLog, ['start', 'stop'])
})

test('D4: an exit while a confirm covers a saved app still saves that app', async t => {
  const f = make(t)
  f.host.apps.keep(pushUps())
  const app = openSavedApp(f)
  stateOf(app).count = 9
  f.host.nav.push(confirmScreen(f.host, 'Sure?', () => {}))
  f.host.nav.leaveAll()
  assert.equal(f.host.apps.find(app.savedId!)?.state.count, 9)
})

test('a menu pick or an audio frame outside an app and a recording is ignored', t => {
  const f = make(t)
  const home = f.host.nav.top
  f.send({ kind: 'audio', pcm: new Uint8Array(4) })
  f.send({ kind: 'menu', id: 1 })
  assert.equal(f.host.nav.top, home)
  const b = busyScreen(f.host, 'x')
  f.host.nav.reset(b)
  f.send({ kind: 'menu', id: 1 })
  assert.ok(f.host.nav.isTop(b))
})

// ---- a countdown while the app is away (#87) -------------------------------------

test('a running countdown shows the true time when the app is opened again after being left', async t => {
  const f = make(t, { saved: [example('rest-timer')] })
  const app = openSavedApp(f)
  f.send(tap()) // starts it at 30
  await f.settle()
  assert.equal(stateOf(app).left, 30)
  f.send({ kind: 'double' }) // home: leaving saves the state and remembers the end time
  f.wall.ms += 20_000
  const again = openSavedApp(f)
  await f.settle()
  assert.equal(stateOf(again).left, 10)
  assert.equal(f.host.apps.find(again.savedId!)!.state.left, 10)
})

test('a countdown that ran out while away is finished on reopen and runs its then once', async t => {
  const f = make(t, { saved: [example('rest-timer')] })
  openSavedApp(f)
  f.send(tap())
  await f.settle()
  f.send({ kind: 'double' })
  f.wall.ms += 600_000
  const again = openSavedApp(f)
  await f.settle()
  assert.equal(stateOf(again).left, 0)
  assert.equal(stateOf(again).sets, 1)
  f.send({ kind: 'double' })
  const third = openSavedApp(f)
  await f.settle()
  assert.equal(stateOf(third).sets, 1)
})
