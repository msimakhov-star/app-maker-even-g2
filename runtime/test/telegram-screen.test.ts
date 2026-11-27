// Pairing Telegram at first use: a send from an unpaired device opens the pairing screen, and the
// same send runs again once the chat is paired, behind the confirm the wearer already tapped.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { AppScreen } from '../src/screens/app.ts'
import { CONFIRM_GRACE_MS } from '../src/screens/confirm.ts'
import { POLL_MS, telegramView } from '../src/screens/telegram.ts'
import { example, fakeHost, tap, type Fake } from './fake-host.ts'

const make = (t: TestContext): Fake => {
  const f = fakeHost()
  t.after(() => f.done())
  return f
}

/** Opens Running late (one tap sends to Telegram, after a confirm) and taps it, then yes. */
async function sendFromRunningLate(f: Fake): Promise<AppScreen> {
  f.generate.answer = async () => ({ kind: 'spec', spec: example('running-late') })
  f.send(tap())
  f.send(tap(0, 'requests'))
  await f.settle()
  const app = f.host.nav.top as AppScreen
  f.send(tap()) // the app's tap: asks to confirm
  await f.settle()
  assert.match(f.topText(), /Send to Telegram\?/)
  await f.clock.advance(CONFIRM_GRACE_MS)
  f.send(tap()) // yes
  await f.settle()
  return app
}

const notPaired = { ok: false, text: 'Telegram is not paired with these glasses', code: 'not_paired' }

test('a send from an unpaired device shows the pairing code, then sends once paired', async t => {
  const f = make(t)
  let paired = false
  f.call.answer = async () => (paired ? { ok: true, text: 'Sent' } : notPaired)
  f.telegram.status = async () => ({ paired })
  const app = await sendFromRunningLate(f)

  await f.settle()
  assert.match(f.topText(), /Connect Telegram/)
  assert.match(f.topText(), /ABC234/)
  assert.match(f.topText(), /@TestBot/)
  assert.ok(f.statuses.some(s => s.includes('ABC234') && s.includes('@TestBot')), 'the phone shows the code too')
  assert.equal(f.callCalls.length, 1)

  await f.clock.advance(POLL_MS)
  assert.equal(f.host.nav.top === app, false, 'still waiting while not paired')
  paired = true
  await f.clock.advance(POLL_MS)
  await f.settle()

  assert.equal(f.host.nav.top, app, 'back on the app')
  assert.equal(f.callCalls.length, 2, 'the same send ran again')
  assert.deepEqual(f.callCalls[1], f.callCalls[0])
  assert.equal(app.session.state.status, 'Sent')
})

test('a double tap on the pairing screen gives up: back on the app, which reads Cancelled', async t => {
  const f = make(t)
  f.call.answer = async () => notPaired
  const app = await sendFromRunningLate(f)
  await f.settle()
  assert.match(f.topText(), /Connect Telegram/)

  f.send({ kind: 'double' })
  await f.settle()
  assert.equal(f.host.nav.top, app)
  assert.equal(app.session.state.status, 'Cancelled')
  assert.equal(f.callCalls.length, 1, 'nothing was sent again')
})

test('a pairing error is shown, and a double tap goes back', async t => {
  const f = make(t)
  f.call.answer = async () => notPaired
  f.telegram.pair = async () => {
    throw new Error('Telegram is not set up on the server')
  }
  const app = await sendFromRunningLate(f)
  await f.settle()
  assert.match(f.topText(), /Telegram is not set up on the server/)
  f.send({ kind: 'double' })
  await f.settle()
  assert.equal(f.host.nav.top, app)
  assert.equal(app.session.state.status, 'Cancelled')
})

test('any other failed call is left alone: no pairing screen', async t => {
  const f = make(t)
  f.call.answer = async () => ({ ok: false, text: 'Telegram is not reachable right now' })
  const app = await sendFromRunningLate(f)
  await f.settle()
  assert.equal(f.host.nav.top, app)
  assert.equal(app.session.state.status, 'Telegram is not reachable right now')
  assert.deepEqual(f.telegramCalls, [])
})

test('going home while waiting stops the polling and leaves the send unsent', async t => {
  const f = make(t)
  f.call.answer = async () => notPaired
  await sendFromRunningLate(f)
  await f.settle()
  f.host.nav.reset(f.host.home())
  const polls = f.telegramCalls.length
  await f.clock.advance(3 * POLL_MS)
  assert.equal(f.telegramCalls.length, polls, 'no polling after the screen left')
  assert.equal(f.callCalls.length, 1)
})

test('the pairing text fits the glasses', () => {
  const spec = telegramView({ kind: 'code', code: 'ABC234', bot: 'ExampleBot', since: 0 })
  const text = [spec.title, ...spec.body.map(b => ('text' in b ? b.text : '')), ...(spec.footer ?? [])].join('\n')
  assert.ok(text.length < 200)
  assert.ok(!/[\u2013\u2014]/.test(text))
})
