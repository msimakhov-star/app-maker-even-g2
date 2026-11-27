import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { CONFIRM_GRACE_MS, confirmScreen } from '../src/screens/confirm.ts'
import { fakeHost, tap } from './fake-host.ts'

const make = (t: TestContext) => {
  const f = fakeHost()
  t.after(() => f.done())
  const answers: boolean[] = []
  const screen = confirmScreen(f.host, 'Sure?', yes => void answers.push(yes))
  f.host.nav.push(screen)
  return { f, answers, screen }
}

test('confirm: a tap right after it appears is ignored, a later tap says yes', async t => {
  const { f, answers, screen } = make(t)
  await f.clock.advance(CONFIRM_GRACE_MS - 1)
  f.send(tap())
  assert.deepEqual(answers, [])
  assert.equal(f.host.nav.top, screen)
  await f.clock.advance(1)
  f.send(tap())
  assert.deepEqual(answers, [true])
  assert.notEqual(f.host.nav.top, screen)
})

test('confirm: a swipe or a double tap right after it appears is still no', (t: TestContext) => {
  for (const input of [{ kind: 'double' }, { kind: 'swipe_up' }, { kind: 'swipe_down' }] as const) {
    const { f, answers } = make(t)
    f.send(input)
    assert.deepEqual(answers, [false], input.kind)
  }
})

test('confirm: removed without an answer says no, once', (t: TestContext) => {
  const { f, answers } = make(t)
  f.host.nav.reset(f.host.home())
  assert.deepEqual(answers, [false])
  f.host.nav.leaveAll()
  assert.deepEqual(answers, [false])
})

test('confirm: yes is reported once and not followed by a no', async t => {
  const { f, answers } = make(t)
  await f.clock.advance(CONFIRM_GRACE_MS)
  f.send(tap())
  f.send(tap())
  f.host.nav.leaveAll()
  assert.deepEqual(answers, [true])
})

test('confirm: no is reported once', (t: TestContext) => {
  const { f, answers } = make(t)
  f.send({ kind: 'double' })
  f.host.nav.leaveAll()
  assert.deepEqual(answers, [false])
})
