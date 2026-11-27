import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeReminders } from '../src/reminders.ts'

/** A fake clock: `later` timers run when `advance` passes their time. */
function clock() {
  let now = 1_000_000
  let timers: { at: number; run: () => void; live: boolean }[] = []
  return {
    now: () => now,
    later: (run: () => void, ms: number) => {
      const t = { at: now + ms, run, live: true }
      timers.push(t)
      return () => void (t.live = false)
    },
    async advance(ms: number) {
      now += ms
      const due = timers.filter(t => t.live && t.at <= now)
      timers = timers.filter(t => !due.includes(t))
      for (const t of due) t.run()
      await new Promise(r => setImmediate(r))
    },
  }
}

function setup(over: { paired?: boolean; fail?: number; file?: string; maxTotal?: number } = {}) {
  const c = clock()
  const sent: { text: string; device?: string }[] = []
  let failures = over.fail ?? 0
  const r = makeReminders({
    send: async (args, device) => {
      if (failures-- > 0) return { ok: false, text: 'down' }
      sent.push({ text: args.text!, device })
      return { ok: true, text: 'Sent' }
    },
    paired: () => over.paired ?? true,
    file: over.file ?? '',
    now: c.now,
    later: c.later,
    ...(over.maxTotal ? { maxTotal: over.maxTotal } : {}),
  })
  return { r, c, sent }
}

test('sends the text to the device chat when it is due, not before', async () => {
  const { r, c, sent } = setup()
  assert.deepEqual(await r.remind({ minutes: '10', text: ' Stretch ' }, 'dev1'), { ok: true, text: 'Reminder in 10 min, on Telegram' })
  await c.advance(9 * 60_000)
  assert.equal(sent.length, 0)
  await c.advance(60_000)
  assert.deepEqual(sent, [{ text: 'Reminder: Stretch', device: 'dev1' }])
  assert.equal(r.pending().length, 0)
})

test('refuses bad minutes, empty text, an unpaired device, and too many waiting', async () => {
  const { r } = setup()
  for (const minutes of ['0', '1441', 'x', '2.5']) assert.equal((await r.remind({ minutes, text: 'x' }, 'd')).ok, false, minutes)
  assert.equal((await r.remind({ minutes: '5', text: '  ' }, 'd')).text, 'Nothing to remind you of')
  assert.deepEqual(await setup({ paired: false }).r.remind({ minutes: '5', text: 'x' }, 'd'), { ok: false, text: 'Pair Telegram first, then try again', code: 'not_paired' })
  for (let i = 0; i < 20; i++) assert.ok((await r.remind({ minutes: '5', text: 'x' }, 'busy')).ok)
  assert.match((await r.remind({ minutes: '5', text: 'x' }, 'busy')).text, /already have 20/)
})

test('a global cap stops reminders across all devices', async () => {
  const { r } = setup({ maxTotal: 3 })
  for (const d of ['a', 'b', 'c']) assert.ok((await r.remind({ minutes: '5', text: 'x' }, d)).ok)
  assert.deepEqual(await r.remind({ minutes: '5', text: 'x' }, 'd'), { ok: false, text: 'Too many reminders waiting, try again later' })
  assert.equal(r.pending().length, 3)
})

test('retries once a minute later when Telegram fails, then gives up', async () => {
  const once = setup({ fail: 1 })
  await once.r.remind({ minutes: '1', text: 'a' }, 'd')
  await once.c.advance(60_000)
  assert.equal(once.sent.length, 0)
  await once.c.advance(60_000)
  assert.equal(once.sent.length, 1)

  const always = setup({ fail: 5 })
  await always.r.remind({ minutes: '1', text: 'a' }, 'd')
  await always.c.advance(60_000)
  await always.c.advance(60_000)
  assert.equal(always.r.pending().length, 0, 'dropped after the retry')
})

test('a restart reschedules saved reminders', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'remind-')), 'reminders.json')
  const before = setup({ file })
  await before.r.remind({ minutes: '3', text: 'Kettle' }, 'dev1')
  const after = setup({ file })
  after.r.start()
  assert.equal(after.r.pending().length, 1)
  await after.c.advance(3 * 60_000)
  assert.deepEqual(after.sent, [{ text: 'Reminder: Kettle', device: 'dev1' }])
})

test('a saved reminder without a device is dropped on load', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'remind-')), 'reminders.json')
  writeFileSync(
    file,
    JSON.stringify([
      { id: 'old', text: 'No device', due: 2_000_000 },
      { id: 'new', device: 'dev1', text: 'Has device', due: 2_000_000 },
    ]),
  )
  const s = setup({ file })
  s.r.start()
  assert.deepEqual(s.r.pending().map(x => x.id), ['new'])
})

test('forDevice lists one device soonest first; cancel drops it and its timer', async () => {
  const { r, sent, c } = setup()
  await r.remind({ minutes: '30', text: 'b' }, 'dev')
  await r.remind({ minutes: '5', text: 'a' }, 'dev')
  await r.remind({ minutes: '5', text: 'x' }, 'other')
  const mine = r.forDevice('dev')
  assert.deepEqual(mine.map(x => x.text), ['a', 'b'])
  assert.equal(r.cancel('other', mine[0]!.id), false)
  assert.equal(r.cancel('dev', mine[0]!.id), true)
  assert.equal(r.cancel('dev', mine[0]!.id), false)
  await c.advance(60 * 60_000)
  assert.deepEqual(sent.map(s => s.text).sort(), ['Reminder: b', 'Reminder: x'])
})
