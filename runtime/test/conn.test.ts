// The phone page's status pill: the icon must never say "ok" while the text reports a failure.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connView, pairingCode, plainError } from '../src/conn.ts'

test('an error is never shown as ok, even when the server is reachable', () => {
  const v = connView('createStartUpPageContainer failed: 1, and the rebuild after it failed too', true, 'ok')
  assert.equal(v.state, 'bad')
  assert.equal(v.sub, 'the glasses did not respond')
})

test('an unreachable server is bad whatever the last text was', () => {
  assert.deepEqual(connView('Ready. Server: http://localhost:8787', false, 'down'), {
    state: 'bad',
    title: 'Problem',
    sub: "can't reach App Maker",
  })
  assert.equal(connView('Ready', false, 'error').state, 'bad')
})

test('before anything is known the pill waits', () => {
  assert.equal(connView(null, false, 'unknown').state, 'wait')
  assert.equal(connView('Ready', false, 'unknown').state, 'wait')
  assert.equal(connView('Asking http://localhost:8787 for "a timer"...', false, 'ok').state, 'wait')
})

test('ok shows the last thing that happened, without URLs', () => {
  assert.deepEqual(connView('Ready. Server: http://localhost:8787', false, 'ok'), { state: 'ok', title: 'Ready', sub: 'connected' })
  assert.deepEqual(connView('Running "Rest timer"', false, 'ok'), { state: 'ok', title: 'Running', sub: 'Rest timer' })
  const pairing = 'Telegram: send the code 4821 to @AppMakerBot in Telegram'
  assert.deepEqual(connView(pairing, false, 'ok'), { state: 'ok', title: 'Ready', sub: pairing })
})

test('plain errors stay readable, technical ones are shortened', () => {
  assert.equal(plainError('Finish what the glasses show first, then open it.'), 'Finish what the glasses show first, then open it.')
  assert.equal(plainError('Could not make the app: TypeError: fetch failed at http://x'), 'Could not make the app')
  assert.equal(plainError('Bridge storage failed: quota'), 'the glasses did not respond')
  assert.equal(plainError('xY: {"a":1}'), 'something went wrong, see details')
})

test('the pairing code is read from the Telegram status line, and only from it', () => {
  assert.deepEqual(pairingCode('Telegram: send the code 4821 to @AppMakerBot in Telegram'), { code: '4821', bot: 'AppMakerBot' })
  assert.equal(pairingCode('Telegram connected'), null)
  assert.equal(pairingCode('Running "send the code 1 to @x in Telegram"'), null)
  assert.equal(pairingCode(null), null)
})
