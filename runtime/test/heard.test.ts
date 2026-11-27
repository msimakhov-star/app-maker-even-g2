// The "HEARD" check after an app's listen action, driven through the fake host (the fake's
// fake clock is stepped by hand, so nothing waits in real time).
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { HEARD_MS, isShortPhrase, wordCount } from '../src/screens/heard.ts'
import type { AppScreen } from '../src/screens/app.ts'
import { example, fakeHost, tap, type Fake } from './fake-host.ts'

/** Opens the shopping list and picks "Add by voice" with `phrase` as what the microphone hears. */
async function addByVoice(t: TestContext, phrase: string): Promise<{ f: Fake; app: AppScreen }> {
  const f = fakeHost({ fakeHeard: phrase, saved: [example('shopping-list')] })
  t.after(() => f.done())
  f.send(tap())
  f.send(tap(0, 'mine'))
  const app = f.host.nav.top as AppScreen
  assert.equal(app.kind, 'app')
  f.send({ kind: 'menu', id: 1 })
  await f.settle()
  return { f, app }
}

const items = (app: AppScreen) => app.session.state.items

test('wordCount drops trailing punctuation and whitespace', () => {
  assert.equal(wordCount('Oat milk.'), 2)
  assert.equal(wordCount('  '), 0)
  assert.equal(wordCount('one two three four five'), 5)
  assert.equal(isShortPhrase('Oat milk.'), true)
  assert.equal(isShortPhrase('one two three'), true)
  assert.equal(isShortPhrase('one two three four'), false)
  assert.equal(isShortPhrase(''), false)
})

test('a short phrase shows HEARD, and after the delay it is kept', async t => {
  const { f, app } = await addByVoice(t, 'Oat milk.')
  assert.equal(f.host.nav.top.kind, 'heard')
  assert.match(f.topText(), /^Heard\nOat milk\ntap: keep  ·  double-tap: say again$/)
  assert.deepEqual(items(app), [])
  await f.clock.advance(HEARD_MS - 1)
  assert.equal(f.host.nav.top.kind, 'heard', 'still up just before the delay')
  await f.clock.advance(1)
  assert.equal(f.host.nav.top, app)
  assert.deepEqual(items(app), ['Oat milk'])
})

test('inside an app "Thank you" is kept: it can be the message the wearer wants sent', async t => {
  const { f, app } = await addByVoice(t, 'Thank you.')
  f.send({ kind: 'tap' })
  await f.settle()
  assert.deepEqual(items(app), ['Thank you'])
})

test('a tap keeps it at once', async t => {
  const { f, app } = await addByVoice(t, 'bread')
  f.send({ kind: 'tap' })
  await f.settle()
  assert.equal(f.host.nav.top, app)
  assert.deepEqual(items(app), ['bread'])
})

test('a double tap records again, and the second phrase is kept', async t => {
  const { f, app } = await addByVoice(t, 'Oatmild')
  f.host.fakeHeard = 'oat milk'
  f.send({ kind: 'double' })
  await f.settle()
  assert.equal(f.host.nav.top.kind, 'heard')
  assert.match(f.topText(), /oat milk/)
  await f.clock.advance(HEARD_MS)
  assert.deepEqual(items(app), ['oat milk'])
})

test('after 2 retries the third phrase is kept without asking', async t => {
  const { f, app } = await addByVoice(t, 'one')
  f.host.fakeHeard = 'two'
  f.send({ kind: 'double' })
  await f.settle()
  f.host.fakeHeard = 'three'
  f.send({ kind: 'double' })
  await f.settle()
  assert.equal(f.host.nav.top, app) // no third HEARD screen
  assert.deepEqual(items(app), ['three'])
})

test('a phrase of four words is used at once', async t => {
  const { f, app } = await addByVoice(t, 'a loaf of bread')
  assert.equal(f.host.nav.top, app)
  assert.deepEqual(items(app), ['a loaf of bread'])
})

test('leaving while HEARD is up adds nothing', async t => {
  const { f, app } = await addByVoice(t, 'bread')
  assert.equal(f.host.nav.top.kind, 'heard')
  f.host.nav.reset(f.host.home())
  await f.clock.advance(HEARD_MS)
  assert.deepEqual(items(app), [])
})
