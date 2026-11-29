// The link to the phone page: what it is told about the glasses, and what its buttons do.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { AppSpec } from '@appmaker/shared'
import { phoneLink, type PhoneViewData } from '../src/host/phone-link.ts'
import type { AppScreen } from '../src/screens/app.ts'
import { confirmScreen } from '../src/screens/confirm.ts'
import { busyScreen, noticeScreen } from '../src/screens/message.ts'
import { questionScreen } from '../src/screens/question.ts'
import { example, fakeHost, tap, type Fake } from './fake-host.ts'

function setup(t: TestContext, opts: Parameters<typeof fakeHost>[0] = {}) {
  const f = fakeHost(opts)
  t.after(() => f.done())
  const views: PhoneViewData[] = []
  const link = phoneLink(f.host, { publish: v => void views.push(v) })
  const view = () => {
    link.sync()
    return views.at(-1)!
  }
  return { f, link, view }
}

const pushUps = () => example('push-ups')
const shopping = () => example('shopping-list')

/** Opens the saved app in row 0 of My apps. */
function openRow0(f: Fake): AppScreen {
  f.send(tap())
  f.send(tap(0, 'mine'))
  return f.host.nav.top as AppScreen
}

// ---- sync -------------------------------------------------------------------------

test('sync on home: no app, nothing to change, the saved apps listed', t => {
  const { view } = setup(t, { saved: [pushUps()] })
  const v = view()
  assert.equal(v.app, null)
  assert.equal(v.canChange, false)
  assert.equal(v.working, false)
  assert.deepEqual(v.apps.map(a => [a.name, a.open]), [['Push-ups', false]])
})

test('sync on an app: the app is set, it can be changed, and its row is marked open', t => {
  const { f, view } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  const v = view()
  assert.equal(v.app?.spec, app.session.spec)
  assert.equal(v.canChange, true)
  assert.equal(v.working, false)
  assert.equal(v.apps[0]!.open, true)
})

test('sync under a busy screen over the app: working, and no change', t => {
  const { f, view } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  f.host.nav.push(busyScreen(f.host, 'Changing your app...'))
  const v = view()
  assert.equal(v.app?.spec, app.session.spec)
  assert.equal(v.working, true)
  assert.equal(v.canChange, false)
})

test('sync under a notice or a question over the app: the app stays and it can be changed', t => {
  const { f, view } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  f.host.nav.push(noticeScreen(f.host, 'Delete?'))
  assert.equal(view().canChange, true)
  f.host.nav.replace(questionScreen(f.host, 'x', 'Which?', ['A', 'B'], { change: app }))
  const v = view()
  assert.equal(v.canChange, true)
  assert.equal(v.app?.spec, app.session.spec)
})

test('sync under a confirm over the app: it cannot be changed', t => {
  const { f, view } = setup(t, { saved: [pushUps()] })
  openRow0(f)
  f.host.nav.push(confirmScreen(f.host, 'Sure?', () => {}))
  assert.equal(view().canChange, false)
})

test('sync after going home or to a list drops the app', t => {
  const { f, view } = setup(t, { saved: [pushUps()] })
  openRow0(f)
  f.send({ kind: 'double' })
  assert.equal(view().app, null)
  f.send(tap())
  assert.equal(view().app, null)
})

test('a notice with no app under it (a failed create) cannot change anything', t => {
  const { f, view } = setup(t)
  f.host.nav.reset(noticeScreen(f.host, 'Could not make the app'))
  const v = view()
  assert.equal(v.app, null)
  assert.equal(v.canChange, false)
})

// ---- rename -----------------------------------------------------------------------

test('rename with an empty name returns the error text and changes nothing', t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  const id = f.host.apps.list()[0]!.id
  assert.equal(link.handlers.rename(id, '   '), 'Type a name first.')
  assert.equal(f.host.apps.find(id)?.spec.name, 'Push-ups')
})

test('rename changes the saved name and the open app spec, and writes a status', t => {
  const { f, link, view } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  const id = app.savedId!
  assert.equal(link.handlers.rename(id, '  Gym   reps '), null)
  assert.equal(f.host.apps.find(id)?.spec.name, 'Gym reps')
  assert.equal(app.session.spec.name, 'Gym reps')
  assert.ok(f.statuses.includes('Renamed to "Gym reps"'))
  assert.equal(view().apps[0]!.name, 'Gym reps')
})

test('rename of an app that is not open leaves the open app alone', t => {
  const { f, link } = setup(t, { saved: [pushUps(), shopping()] })
  const app = openRow0(f) // the most recent one is the shopping list
  const other = f.host.apps.list().find(a => a.id !== app.savedId)!
  link.handlers.rename(other.id, 'Renamed')
  assert.notEqual(app.session.spec.name, 'Renamed')
})

test('rename while My apps shows gives the glasses a fresh list', t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  f.send(tap())
  const before = f.host.nav.top
  link.handlers.rename(f.host.apps.list()[0]!.id, 'Gym reps')
  assert.notEqual(f.host.nav.top, before)
  const list = f.host.nav.top.view().page.containers.find(c => c.type === 'list')
  assert.deepEqual(list?.type === 'list' ? list.items : [], ['Gym reps', 'Example apps'])
})

// ---- remove -----------------------------------------------------------------------

test('remove of the open app goes home and does not save it again', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  app.session.state.count = 4
  link.handlers.remove(app.savedId!)
  await f.host.apps.flush()
  assert.match(f.topText(), /^App Maker\n/)
  assert.equal(f.host.apps.list().length, 0)
  assert.ok(f.statuses.includes('Deleted "Push-ups"'))
})

test('remove of another app leaves the open app where it is', t => {
  const { f, link } = setup(t, { saved: [pushUps(), shopping()] })
  const app = openRow0(f)
  const other = f.host.apps.list().find(a => a.id !== app.savedId)!
  link.handlers.remove(other.id)
  assert.ok(f.host.nav.isTop(app))
  assert.equal(f.host.apps.list().length, 1)
})

test('remove while My apps shows refreshes the list, or goes home when none are left', t => {
  const { f, link } = setup(t, { saved: [pushUps(), shopping()] })
  f.send(tap())
  const [first, second] = f.host.apps.list()
  link.handlers.remove(first!.id)
  assert.match(f.topText(), /^My apps\n/)
  const list = f.host.nav.top.view().page.containers.find(c => c.type === 'list')
  assert.deepEqual(list?.type === 'list' ? list.items : [], [second!.spec.name, 'Example apps'])
  link.handlers.remove(second!.id)
  assert.match(f.topText(), /^App Maker\n/)
})

// ---- open -------------------------------------------------------------------------

test('open from home opens the saved app with its state', t => {
  const { f, link } = setup(t)
  const saved = f.host.apps.keep(pushUps(), { count: 3, status: '' })
  link.handlers.open(saved.id)
  const app = f.host.nav.top as AppScreen
  assert.equal(app.savedId, saved.id)
  assert.equal(app.session.state.count, 3)
})

test('open from the example list and from My apps works', t => {
  const { f, link } = setup(t)
  const saved = f.host.apps.keep(pushUps())
  f.send(tap()) // My apps
  link.handlers.open(saved.id)
  assert.equal((f.host.nav.top as AppScreen).savedId, saved.id)
})

test('open while another app is open saves that app first', t => {
  const { f, link } = setup(t, { saved: [pushUps(), shopping()] })
  const app = openRow0(f)
  app.session.state.heard = 'kept'
  const other = f.host.apps.list().find(a => a.id !== app.savedId)!
  link.handlers.open(other.id)
  assert.equal(f.host.apps.find(app.savedId!)?.state.heard, 'kept')
  assert.equal((f.host.nav.top as AppScreen).savedId, other.id)
})

test('open while a recording is on top is ignored', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  f.send({ kind: 'long_press' })
  await f.settle()
  const recording = f.host.nav.top
  link.handlers.open(f.host.apps.list()[0]!.id)
  assert.equal(f.host.nav.top, recording)
})

test('open while a confirm or busy screen is on top is ignored', t => {
  const { f, link } = setup(t, { saved: [pushUps(), shopping()] })
  const app = openRow0(f)
  const other = f.host.apps.list().find(a => a.id !== app.savedId)!
  const busy = busyScreen(f.host, 'x')
  f.host.nav.push(busy)
  link.handlers.open(other.id)
  assert.ok(f.host.nav.isTop(busy))
  // The page's Open button must not look broken: the phone says why nothing happened.
  assert.equal(f.statuses.at(-1), 'ERROR Finish what the glasses show first, then open it.')
})

// ---- change and answer ---------------------------------------------------------------

test('change sends a request with the open app as the one to change', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  await link.handlers.change('add a note')
  assert.equal(f.generateCalls.at(-1)?.request, 'add a note')
  assert.equal(f.generateCalls.at(-1)?.current, app.session.spec)
})

test('a change of a start value reaches the glasses: an untouched value takes the new start', async t => {
  const { f, link } = setup(t, { saved: [{ ...pushUps(), state: { count: 0, status: '', goal: 8 } }] })
  openRow0(f)
  f.send(tap())
  f.generate.answer = async () => ({ kind: 'spec', spec: { ...pushUps(), state: { count: 0, status: '', goal: 10 } } as AppSpec })
  await link.handlers.change('make the goal 10')
  const app = f.host.nav.top as AppScreen
  assert.equal(app.session.state.goal, 10)
  // The tap the wearer made is kept.
  assert.equal(app.session.state.count, 1)
  assert.equal(f.host.apps.find(app.savedId!)!.state.goal, 10)
})

test('change with no app open does nothing', async t => {
  const { f, link } = setup(t)
  await link.handlers.change('add a note')
  assert.equal(f.generateCalls.length, 0)
})

test('answer passes the option to the question on the glasses, as the same request', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  f.generate.answer = async () => ({ kind: 'question', question: 'Which red?', options: ['Dark', 'Light'] })
  await link.handlers.change('make it red')
  assert.match(f.topText(), /\nWhich red\?\n/)
  f.generate.answer = async (): Promise<never> => ({ kind: 'spec', spec: pushUps() }) as never
  await link.handlers.answer('Light')
  assert.equal(f.generateCalls.at(-1)?.answer, 'Light')
  assert.equal(f.generateCalls.at(-1)?.request, 'make it red')
  assert.equal(f.generateCalls.at(-1)?.current, app.session.spec)
})

test('answer when no question is showing does nothing', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  openRow0(f)
  await link.handlers.answer('Light')
  assert.equal(f.generateCalls.length, 0)
})

// ---- replies for the phone page ------------------------------------------------------

test('a request clears the reply box first', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  openRow0(f)
  await link.handlers.change('x')
  assert.equal(f.replies[0]?.kind, 'clear')
})

test('a successful change tells the phone what the glasses show', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  openRow0(f)
  f.generate.answer = async () => ({ kind: 'spec', spec: { ...pushUps(), name: 'Push-ups plus' } as AppSpec })
  await link.handlers.change('x')
  assert.deepEqual(f.replies.at(-1), { kind: 'ok', text: 'Changed. The glasses show "Push-ups plus".', options: undefined })
})

test('a refused change, a question and a failed change each reach the reply box', async t => {
  const { f, link } = setup(t, { saved: [pushUps()] })
  const app = openRow0(f)
  f.generate.answer = async () => ({ kind: 'cannot', reason: 'no camera' })
  await link.handlers.change('x')
  assert.deepEqual(f.replies.at(-1), { kind: 'cannot', text: "Can't change that: no camera", options: undefined })
  f.host.nav.popTo(app)
  f.generate.answer = async () => ({ kind: 'question', question: 'Which?', options: ['A', 'B'] })
  await link.handlers.change('x')
  assert.deepEqual(f.replies.at(-1), { kind: 'question', text: 'Which?', options: ['A', 'B'] })
  f.host.nav.popTo(app)
  f.generate.answer = async () => {
    throw new Error('boom')
  }
  await link.handlers.change('x')
  assert.deepEqual(f.replies.at(-1), { kind: 'error', text: 'Could not change the app: Something went wrong. Try again.', options: undefined })
})

test('a refusal to MAKE an app (not a change) says nothing to the reply box', async t => {
  const { f } = setup(t)
  f.generate.answer = async () => ({ kind: 'cannot', reason: 'no camera' })
  f.send(tap())
  f.send(tap(0, 'requests'))
  await f.settle()
  assert.ok(!f.replies.some(r => r.kind === 'cannot' || r.kind === 'error'))
})
