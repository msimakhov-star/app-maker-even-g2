// Raw SDK events to host inputs, including the guard after a long press release.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OsEventTypeList as T, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { InputReader } from '../src/host/input.ts'

// Events are plain objects here: the reader only looks at which envelope is set and its fields.
const ev = (e: unknown) => e as EvenHubEvent
const list = (eventType?: T, index = 2, name = 'row', container = 'items') =>
  ev({ listEvent: { containerName: container, currentSelectItemIndex: index, currentSelectItemName: name, ...(eventType === undefined ? {} : { eventType }) } })
const text = (eventType?: T) => ev({ textEvent: eventType === undefined ? {} : { eventType } })
const sys = (eventType?: T) => ev({ sysEvent: eventType === undefined ? {} : { eventType } })

const clock = () => {
  let t = 1000
  return { now: () => t, at: (ms: number) => void (t = ms) }
}

test('a tap with no eventType is a tap (CLICK is 0 and is dropped on the wire)', () => {
  const r = new InputReader()
  assert.deepEqual(r.read(text()), { kind: 'tap' })
  assert.deepEqual(r.read(sys()), { kind: 'tap' })
})

test('a list tap carries the container, index and name', () => {
  assert.deepEqual(new InputReader().read(list()), { kind: 'tap', list: { container: 'items', index: 2, name: 'row' } })
})

test('a list tap without an index is row 0', () => {
  const e = ev({ listEvent: { containerName: 'items' } })
  assert.deepEqual(new InputReader().read(e), { kind: 'tap', list: { container: 'items', index: 0, name: undefined } })
})

test('double tap', () => {
  assert.deepEqual(new InputReader().read(sys(T.DOUBLE_CLICK_EVENT)), { kind: 'double' })
})

test('both swipes', () => {
  const r = new InputReader()
  assert.deepEqual(r.read(sys(T.SCROLL_TOP_EVENT)), { kind: 'swipe_up' })
  assert.deepEqual(r.read(sys(T.SCROLL_BOTTOM_EVENT)), { kind: 'swipe_down' })
})

test('long press and its release', () => {
  const r = new InputReader()
  assert.deepEqual(r.read(text(T.LONG_PRESS_EVENT)), { kind: 'long_press' })
  assert.deepEqual(r.read(text(T.LONG_PRESS_RELEASE_EVENT)), { kind: 'long_release' })
})

test('a menu pick', () => {
  assert.deepEqual(new InputReader().read(ev({ menuItemClickEvent: { itemID: 3 } })), { kind: 'menu', id: 3 })
})

test('an audio frame', () => {
  const pcm = new Uint8Array([1, 2, 3])
  assert.deepEqual(new InputReader().read(ev({ audioEvent: { audioPcm: pcm } })), { kind: 'audio', pcm })
})

test('an audio frame given as a plain number array is turned into bytes', () => {
  const got = new InputReader().read(ev({ audioEvent: { audioPcm: [1, 2, 3] } }))
  assert.equal(got?.kind, 'audio')
  assert.ok(got?.kind === 'audio' && got.pcm instanceof Uint8Array)
  assert.deepEqual(got?.kind === 'audio' ? [...got.pcm] : [], [1, 2, 3])
})

test('both exit events', () => {
  const r = new InputReader()
  assert.deepEqual(r.read(sys(T.SYSTEM_EXIT_EVENT)), { kind: 'exit' })
  assert.deepEqual(r.read(sys(T.ABNORMAL_EXIT_EVENT)), { kind: 'exit' })
})

test('an event with no envelope, or an unmapped type, is ignored', () => {
  const r = new InputReader()
  assert.equal(r.read(ev({})), null)
  assert.equal(r.read(sys(T.FOREGROUND_ENTER_EVENT)), null)
})

test('guard: a list tap 100 ms after a long press release is dropped', () => {
  const c = clock()
  const r = new InputReader(c.now)
  c.at(1000)
  r.read(list(T.LONG_PRESS_RELEASE_EVENT))
  c.at(1100)
  assert.equal(r.read(list()), null)
})

test('guard: a list tap 500 ms after a release is kept', () => {
  const c = clock()
  const r = new InputReader(c.now)
  c.at(1000)
  r.read(list(T.LONG_PRESS_RELEASE_EVENT))
  c.at(1500)
  assert.equal(r.read(list())?.kind, 'tap')
})

test('guard: a text tap inside the window is kept', () => {
  const c = clock()
  const r = new InputReader(c.now)
  c.at(1000)
  r.read(text(T.LONG_PRESS_RELEASE_EVENT))
  c.at(1100)
  assert.deepEqual(r.read(text()), { kind: 'tap' })
})

test('guard: the release itself is still reported', () => {
  const c = clock()
  const r = new InputReader(c.now)
  assert.deepEqual(r.read(list(T.LONG_PRESS_RELEASE_EVENT)), { kind: 'long_release' })
})

test('no release yet: a list tap is kept', () => {
  const c = clock()
  c.at(0)
  assert.equal(new InputReader(c.now).read(list())?.kind, 'tap')
})
