// The frame loop behind the busy dots (host/animate.ts) and the busy screen that runs it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { animate, DOT_FRAMES, dotsFrame, DOTS_MS, type Clock } from '../src/host/animate.ts'
import { busyCard, busyScreen } from '../src/screens/message.ts'
import { fakeHost } from './fake-host.ts'

/** A clock that only moves when the test says so. */
function manualClock() {
  let t = 0
  let timers: { at: number; fire: () => void }[] = []
  const clock: Clock = {
    now: () => t,
    wait(ms) {
      let fire!: () => void
      const done = new Promise<void>(r => (fire = r))
      const timer = { at: t + ms, fire }
      timers.push(timer)
      return { done, cancel: () => ((timers = timers.filter(x => x !== timer)), fire()) }
    },
  }
  const flush = () => new Promise<void>(r => setImmediate(r))
  return {
    clock,
    pending: () => timers.length,
    async advance(ms: number) {
      const end = t + ms
      for (;;) {
        const next = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        t = next.at
        timers = timers.filter(x => x !== next)
        next.fire()
        await flush()
      }
      t = end
      await flush()
    },
  }
}

test('dot frames cycle "", " ·", " ··", " ···" every 350 ms', () => {
  assert.deepEqual([0, 349, 350, 700, 1050, 1400].map(dotsFrame), ['', '', ' ·', ' ··', ' ···', ''])
  assert.equal(DOTS_MS, 350)
  assert.deepEqual([...DOT_FRAMES], ['', ' ·', ' ··', ' ···'])
})

test('frames are written in order, one awaited write each', async () => {
  const c = manualClock()
  const written: string[] = []
  const a = animate(dotsFrame, DOTS_MS, async t => (written.push(t), true), c.clock)
  await c.advance(DOTS_MS * 5)
  a.stop()
  await a.ended
  assert.deepEqual(written, [' ·', ' ··', ' ···', '', ' ·'])
})

test('a slow write skips frames by elapsed time instead of queuing them', async () => {
  const c = manualClock()
  const written: string[] = []
  let release!: () => void
  const a = animate(
    dotsFrame,
    DOTS_MS,
    t => {
      written.push(t)
      return new Promise<boolean>(r => (release = () => r(true)))
    },
    c.clock,
  )
  await c.advance(DOTS_MS) // frame " ·" starts writing and hangs
  await c.advance(DOTS_MS * 2) // 700 ms more: no new writes while one is in flight
  assert.deepEqual(written, [' ·'])
  release()
  await c.advance(0)
  await c.advance(DOTS_MS) // the next frame is the one for the time now (1400 ms: ""), not " ··"
  assert.deepEqual(written, [' ·', ''])
  a.stop()
  release()
  await a.ended
})

test('stop ends the loop at once: no write after stop, and no timer is left behind', async () => {
  const c = manualClock()
  const written: string[] = []
  const a = animate(dotsFrame, DOTS_MS, async t => (written.push(t), true), c.clock)
  await c.advance(DOTS_MS)
  a.stop()
  await a.ended
  await c.advance(DOTS_MS * 4)
  assert.deepEqual(written, [' ·'])
  assert.equal(c.pending(), 0)
})

test('stop during a write: the loop writes nothing more after it resolves', async () => {
  const c = manualClock()
  const written: string[] = []
  let release!: () => void
  const a = animate(dotsFrame, DOTS_MS, t => (written.push(t), new Promise<boolean>(r => (release = () => r(true)))), c.clock)
  await c.advance(DOTS_MS)
  a.stop()
  release()
  await a.ended
  await c.advance(DOTS_MS * 4)
  assert.deepEqual(written, [' ·'])
})

test('a dropped frame (the page is gone) ends the loop', async () => {
  const c = manualClock()
  let writes = 0
  const a = animate(dotsFrame, DOTS_MS, async () => (writes++, false), c.clock)
  await c.advance(DOTS_MS * 4)
  await a.ended
  assert.equal(writes, 1)
})

test('off switch: the busy title is exactly the static one, with "..."', () => {
  const off = busyCard({ title: 'Making your app', body: [] }, false)
  const on = busyCard({ title: 'Making your app', body: [] }, true)
  const title = (c: typeof on) => (c.page.containers[0] as { text: string }).text
  assert.equal(title(off), 'Making your app...')
  assert.equal(title(on), 'Making your app')
})

test('busy screen: dots go to the title of its own page, keep moving after a stray tap, and stop on a double tap', async t => {
  const f = fakeHost()
  t.after(() => f.done())
  const busy = busyScreen(f.host, { title: 'Making your app', body: [] })
  f.host.nav.push(busy)
  await new Promise(r => setTimeout(r, DOTS_MS * 2 + 100))
  assert.ok(f.frames.length >= 1)
  assert.ok(f.frames.every(fr => fr.id === 'title' && fr.page === busy.view().page && /^Making your app( ·+)?$/.test(fr.text)))
  // A stray tap or swipe does nothing on this screen, so the dots keep moving (else it looks frozen).
  busy.on({ kind: 'swipe_down' })
  busy.on({ kind: 'tap' })
  const n = f.frames.length
  await new Promise(r => setTimeout(r, DOTS_MS * 2 + 100))
  assert.ok(f.frames.length > n)
  // The double tap gives up: the dots stop and nothing is written after.
  busy.on({ kind: 'double' })
  const m = f.frames.length
  await new Promise(r => setTimeout(r, DOTS_MS * 2))
  assert.equal(f.frames.length, m)
})

test('busy screen: the request finishing (the screen is replaced) stops the dots', async t => {
  const f = fakeHost()
  t.after(() => f.done())
  const busy = busyScreen(f.host, { title: 'Making your app', body: [] })
  f.host.nav.push(busy)
  await new Promise(r => setTimeout(r, DOTS_MS + 50))
  f.host.nav.reset(f.host.home())
  const n = f.frames.length
  await new Promise(r => setTimeout(r, DOTS_MS * 2))
  assert.equal(f.frames.length, n)
})

test('busy screen: a late microphone chunk does not stop the dots', async t => {
  const f = fakeHost()
  t.after(() => f.done())
  const busy = busyScreen(f.host, { title: 'Working out what you said', body: [] })
  f.host.nav.push(busy)
  busy.on({ kind: 'audio', pcm: new Uint8Array(4) })
  await new Promise(r => setTimeout(r, DOTS_MS * 2 + 100))
  assert.ok(f.frames.length >= 1)
})
