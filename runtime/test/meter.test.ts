// The listening card's level meter (host/animate.ts LevelMeter) and its place on the recording screen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LevelMeter, METER_COLUMNS, METER_GLYPHS, METER_PER_SECOND, meterGlyph, QUIET_METER } from '../src/host/animate.ts'
import { recordingScreen } from '../src/screens/recording.ts'
import { fakeHost } from './fake-host.ts'

const flush = () => new Promise<void>(r => setImmediate(r))

/** `ms` of 16 kHz audio at one constant sample value. */
const tone = (value: number, ms = 100) => {
  const n = 16 * ms
  const view = new DataView(new ArrayBuffer(n * 2))
  for (let i = 0; i < n; i++) view.setInt16(i * 2, value, true)
  return { kind: 'audio' as const, pcm: new Uint8Array(view.buffer) }
}

test('levels map to glyphs on a log scale: quiet at the bottom, loud at the top', () => {
  assert.equal(meterGlyph(0), METER_GLYPHS[0])
  assert.equal(meterGlyph(30), METER_GLYPHS[0])
  assert.equal(meterGlyph(30000), METER_GLYPHS[7])
  assert.ok(METER_GLYPHS.indexOf(meterGlyph(300)) > 0) // speech (SPEECH_RMS) shows
  assert.equal(QUIET_METER.length, METER_COLUMNS)
  assert.equal(METER_PER_SECOND, 5)
})

test('at most 5 writes a second, scrolling left with the newest at the right', async () => {
  let t = 0
  const writes: string[] = []
  const m = new LevelMeter(async s => (writes.push(s), true), () => t)
  for (let i = 0; i < 50; i++) {
    // one chunk every 20 ms for a second: only 5 of them make a frame
    m.add(i < 10 ? 10000 : 0)
    await flush()
    t += 20
  }
  assert.equal(writes.length, 5)
  assert.ok(writes.every(w => w.length === METER_COLUMNS))
  assert.equal(writes[0]!.at(-1), '█')
  assert.equal(writes[1]!.at(-2), '█')
})

test('the loudest chunk since the last frame is the one shown', async () => {
  let t = 0
  const writes: string[] = []
  const m = new LevelMeter(async s => (writes.push(s), true), () => t)
  m.add(0) // frame 1
  await flush()
  t = 50
  m.add(10000) // too soon for a frame, but remembered
  t = 100
  m.add(0)
  t = 200
  m.add(0) // frame 2 shows the loud chunk
  await flush()
  assert.equal(writes.length, 2)
  assert.equal(writes[1]!.at(-1), '█')
})

test('fire and skip: while a write is in flight frames are skipped, never queued, and add() never waits', async () => {
  let t = 0
  let release!: () => void
  let writes = 0
  const m = new LevelMeter(() => (writes++, new Promise<boolean>(r => (release = () => r(true)))), () => t)
  m.add(1000)
  for (let i = 0; i < 20; i++) {
    t += 300
    assert.equal(m.add(1000), undefined) // synchronous
  }
  assert.equal(writes, 1)
  release()
  await flush()
  t += 300
  m.add(1000)
  assert.equal(writes, 2)
})

test('no write after stop, and a dropped frame (the card is gone) stops it', async () => {
  let t = 0
  const writes: string[] = []
  const m = new LevelMeter(async s => (writes.push(s), true), () => t)
  m.add(1000)
  m.stop()
  t += 1000
  m.add(1000)
  assert.equal(writes.length, 1)
  const dropped = new LevelMeter(async () => false, () => t)
  dropped.add(1)
  await flush()
  t += 1000
  dropped.add(1)
  assert.equal(dropped.text.length, METER_COLUMNS)
})

for (const [flow, holdToTalk, prompt] of [
  ['hold to talk', true, 'Say the app you want.'],
  ['tap when done', false, 'Say the change.'],
  ["a made app's listen", false, 'Say an item'],
] as const) {
  test(`recording (${flow}): the meter is line 3 of the listening card and its frames go there only`, async t => {
    const f = fakeHost()
    t.after(() => f.done())
    const rec = recordingScreen(f.host, prompt, holdToTalk)
    f.host.nav.push(rec)
    rec.on(tone(4000))
    const page = rec.view().page
    const meter = page.containers.find(c => c.id === 'meter')
    assert.ok(meter && meter.type === 'text' && meter.text === QUIET_METER && meter.y === 6 + 27 * 3)
    await flush()
    assert.ok(f.frames.length >= 1)
    assert.ok(f.frames.every(fr => fr.page === page && fr.id === 'meter' && fr.text.length === METER_COLUMNS))
    // A gesture stops it at once: later audio writes nothing.
    rec.on({ kind: 'swipe_down' })
    const n = f.frames.length
    for (let i = 0; i < 30; i++) rec.on(tone(4000))
    await flush()
    assert.equal(f.frames.length, n)
  })
}

test('recording: no meter frame once the screen is no longer on top', async t => {
  const f = fakeHost()
  t.after(() => f.done())
  const rec = recordingScreen(f.host, 'Say it', false)
  f.host.nav.push(rec)
  rec.on(tone(4000))
  await flush()
  f.host.nav.push(recordingScreen(f.host, 'other', false)) // covered
  const n = f.frames.length
  for (let i = 0; i < 30; i++) rec.on(tone(4000))
  await flush()
  assert.equal(f.frames.length, n)
})

test('off switch: no meter line on the listening card and no frames', async t => {
  const f = fakeHost()
  t.after(() => f.done())
  const rec = recordingScreen(f.host, 'Say it', false, false)
  f.host.nav.push(rec)
  for (let i = 0; i < 30; i++) rec.on(tone(4000))
  await flush()
  assert.ok(!rec.view().page.containers.some(c => c.id === 'meter'))
  assert.equal(f.frames.length, 0)
})
