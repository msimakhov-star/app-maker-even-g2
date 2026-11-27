// The app screen's guards (#117): a late action never overwrites what leaving saved, and one
// action sequence at a time, whichever path started it.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { AppSpec } from '@appmaker/shared'
import type { AppScreen } from '../src/screens/app.ts'
import { deferred, example, fakeHost, tap, type Fake } from './fake-host.ts'

const make = (t: TestContext): Fake => {
  const f = fakeHost({ saved: [slowTimer()] })
  t.after(() => f.done())
  return f
}

function openSavedApp(f: Fake): AppScreen {
  f.send(tap())
  f.send(tap(0, 'mine'))
  return f.host.nav.top as AppScreen
}

/** The rest timer with a slow step (a server question) in the tap, and in the countdown's then. */
function slowTimer(): AppSpec {
  const spec = example('rest-timer')
  spec.state.said = ''
  const ask = { do: 'ask_ai', prompt: 'hello', into: 'said' } as const
  const page = spec.pages.main!
  page.on = { tap: [ask, { do: 'add', key: 'sets', by: 1 }, { do: 'set', key: 'left', to: 30 }] }
  page.countdown = { key: 'left', then: [ask, { do: 'add', key: 'sets', by: 1 }] }
  return spec
}

const savedSets = (f: Fake, app: AppScreen) => f.host.apps.find(app.savedId!)!.state.sets

test('an action ending after the wearer left does not overwrite the saved app', async t => {
  const f = make(t)
  const app = openSavedApp(f)
  const held = deferred<string>()
  f.ask.answer = () => held.promise
  f.send(tap())
  await f.settle()
  f.send({ kind: 'double' }) // leaving saves the state as it was
  held.resolve('late')
  await f.settle()
  assert.equal(app.session.state.sets, 1)
  assert.equal(savedSets(f, app), 0)
})

test('a retired screen saves nothing when a held action resolves', async t => {
  const f = make(t)
  const app = openSavedApp(f)
  const held = deferred<string>()
  f.ask.answer = () => held.promise
  f.send(tap())
  app.retire()
  held.resolve('late')
  await f.settle()
  assert.equal(savedSets(f, app), 0)
})

test('a tap during a held countdown then does not start a second sequence', async t => {
  const f = make(t)
  f.ask.answer = async () => 'quick'
  openSavedApp(f)
  f.send(tap()) // sets 1 and starts the countdown
  await f.settle()
  f.send({ kind: 'double' })
  f.wall.ms += 600_000 // ran out while away
  const held = deferred<string>()
  f.ask.answer = () => held.promise
  const again = openSavedApp(f) // the resume runs the then and waits on the server
  await f.settle()
  const asks = f.askCalls.length
  f.send(tap())
  await f.settle()
  assert.equal(f.askCalls.length, asks)
  held.resolve('done')
  await f.settle()
  assert.equal(again.session.state.sets, 2) // the first tap and the resume; the second tap was ignored
})

test('time spent under a confirm still comes off the countdown after it is answered', async t => {
  const spec = example('rest-timer')
  const page = spec.pages.main!
  page.on = {
    tap: [{ do: 'set', key: 'left', to: 30 }],
    swipe_down: [{ do: 'call', connector: 'telegram.send', args: { text: 'hi' }, confirm: true }],
  }
  page.countdown = { key: 'left', then: [{ do: 'add', key: 'sets', by: 1 }] }
  const f = fakeHost({ saved: [spec] })
  t.after(() => f.done())
  const app = openSavedApp(f)
  f.send(tap())
  await f.settle()
  assert.equal(app.session.state.left, 30)
  f.send({ kind: 'swipe_down' })
  await f.settle()
  assert.equal(f.host.nav.top.kind, 'confirm')
  f.wall.ms += 10_000 // the confirm stays up for 10 s
  await f.clock.advance(600) // past the confirm's early-tap guard (#116)
  f.send(tap()) // yes
  await f.settle()
  await f.settle()
  await f.clock.advance(250) // the next tick takes the covered time off
  assert.equal(app.session.state.left, 20)
})

test('time under two covers in one gesture is not lost', async t => {
  const spec = example('rest-timer')
  const page = spec.pages.main!
  const send = { do: 'call', connector: 'telegram.send', args: { text: 'hi' }, confirm: true } as const
  page.on = { tap: [{ do: 'set', key: 'left', to: 30 }], swipe_down: [send, send] }
  page.countdown = { key: 'left', then: [{ do: 'add', key: 'sets', by: 1 }] }
  const f = fakeHost({ saved: [spec] })
  t.after(() => f.done())
  const app = openSavedApp(f)
  f.send(tap())
  await f.settle()
  f.send({ kind: 'swipe_down' })
  await f.settle()
  f.wall.ms += 10_000 // under the first confirm
  await f.clock.advance(600) // past the confirm's early-tap guard (#116)
  f.send(tap())
  await f.settle()
  assert.equal(f.host.nav.top.kind, 'confirm')
  f.wall.ms += 5_000 // under the second
  await f.clock.advance(600)
  f.send(tap())
  await f.settle()
  await f.settle()
  await f.clock.advance(250)
  assert.equal(app.session.state.left, 15)
})

test('a normal tap still runs its actions once the last sequence is done', async t => {
  const f = make(t)
  const app = openSavedApp(f)
  f.ask.answer = async () => 'quick'
  f.send(tap())
  await f.settle()
  f.send(tap())
  await f.settle()
  assert.equal(app.session.state.sets, 2)
  assert.equal(savedSets(f, app), 2)
})
