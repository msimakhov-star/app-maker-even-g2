import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readJson, writeJsonAtomic } from '../src/json-file.ts'
import { DeviceStore } from '../src/lock.ts'
import { makeReminders } from '../src/reminders.ts'
import { makeTelegram } from '../src/telegram.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'jf-'))
const quiet = () => mock.method(console, 'error', () => {})
const aside = (d: string, name: string) => readdirSync(d).filter(f => f.startsWith(`${name}.corrupt-`))

test('readJson: a missing file gives the fallback quietly', () => {
  const log = quiet()
  assert.deepEqual(readJson(join(dir(), 'none.json')), undefined)
  assert.equal(log.mock.callCount(), 0)
  log.mock.restore()
})

test('readJson: a corrupt file is renamed aside, logged once, and the fallback returned', () => {
  const d = dir()
  const file = join(d, 'x.json')
  writeFileSync(file, '{"a":')
  const log = quiet()
  assert.equal(readJson(file), undefined)
  assert.equal(log.mock.callCount(), 1)
  log.mock.restore()
  const [kept] = aside(d, 'x.json')
  assert.equal(readFileSync(join(d, kept!), 'utf8'), '{"a":')
  assert.deepEqual(readdirSync(d).filter(f => f === 'x.json'), [])
})

test('readJson: an unreadable file (here a folder) is moved aside and logged once', () => {
  const d = dir()
  mkdirSync(join(d, 'x.json'))
  const log = quiet()
  assert.equal(readJson(join(d, 'x.json')), undefined)
  assert.equal(log.mock.callCount(), 1)
  log.mock.restore()
  assert.equal(aside(d, 'x.json').length, 1)
  assert.equal(readJson(join(d, 'x.json')), undefined) // gone now, so no second log
})

test('devices.json holding null or wrong-shaped values gives an empty store without throwing', () => {
  const d = dir()
  for (const body of ['null', '{"abc":5}', '[1]']) {
    const file = join(d, 'devices.json')
    writeFileSync(file, body)
    assert.equal(new DeviceStore(file).check('abc', 'x'), false)
  }
})

test('writeJsonAtomic creates the folder and leaves no temp file', () => {
  const d = dir()
  writeJsonAtomic(join(d, 'sub', 'x.json'), { a: 1 })
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'sub', 'x.json'), 'utf8')), { a: 1 })
  assert.deepEqual(readdirSync(join(d, 'sub')), ['x.json'])
})

test('a truncated telegram.json is kept aside and the bot keeps working', async () => {
  const d = dir()
  const file = join(d, 'telegram.json')
  writeFileSync(file, '{"pairings":{"dev":12')
  const log = quiet()
  const tg = makeTelegram({ file, token: 't', pollSeconds: 0 })
  assert.deepEqual(await tg.send({ text: 'a' }, 'dev'), { ok: false, text: 'Telegram is not paired with these glasses', code: 'not_paired' })
  log.mock.restore()
  assert.equal(readFileSync(join(d, aside(d, 'telegram.json')[0]!), 'utf8'), '{"pairings":{"dev":12')
})

test('a truncated devices file is kept aside and devices can register again', () => {
  const d = dir()
  const file = join(d, 'devices.json')
  writeFileSync(file, '{"abc":"12')
  const log = quiet()
  const store = new DeviceStore(file)
  log.mock.restore()
  assert.equal(store.check('abc', 'x'), false)
  const c = store.create()
  assert.ok(new DeviceStore(file).check(c.id, c.secret))
  assert.equal(aside(d, 'devices.json').length, 1)
})

test('a truncated reminders file is kept aside and new reminders still work', async () => {
  const d = dir()
  const file = join(d, 'reminders.json')
  writeFileSync(file, '[{"id":"a","text":"x"')
  const log = quiet()
  const r = makeReminders({ send: async () => ({ ok: true, text: '' }), paired: () => true, file, later: () => () => {} })
  r.start()
  log.mock.restore()
  assert.equal(aside(d, 'reminders.json').length, 1)
  assert.equal((await r.remind({ minutes: '5', text: 'tea' }, 'dev')).ok, true)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).length, 1)
})

test('a failing save in fire() does not throw out of the timer', async () => {
  const file = join(dir(), 'reminders.json')
  const timers: (() => void)[] = []
  const sent: string[] = []
  const r = makeReminders({
    send: async a => (sent.push(a.text!), { ok: true, text: '' }),
    paired: () => true,
    file,
    later: run => (timers.push(run), () => {}),
  })
  await r.remind({ minutes: '1', text: 'tea' }, 'dev')
  mkdirSync(`${file}.tmp`) // the temp file path is now a folder, so every save fails
  const log = quiet()
  const rejections: unknown[] = []
  const onRejection = (e: unknown) => rejections.push(e)
  process.on('unhandledRejection', onRejection)
  timers[0]!()
  await new Promise(res => setImmediate(res))
  process.off('unhandledRejection', onRejection)
  const logged = log.mock.callCount()
  log.mock.restore()
  assert.deepEqual(rejections, [])
  assert.equal(sent.length, 1)
  assert.equal(logged, 1)
})
