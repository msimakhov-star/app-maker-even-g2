import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorsAfter, lastId, latestState, type ConsoleEntry } from '../scripts/console.ts'

const e = (id: number, level: string, message: string): ConsoleEntry => ({ id, level, message })

test('errorsAfter keeps only new error-level entries', () => {
  const entries = [e(0, 'error', 'old'), e(1, 'warn', 'meh'), e(2, 'error', 'new'), e(3, 'log', 'fine')]
  assert.deepEqual(errorsAfter(entries, 0).map(x => x.message), ['new'])
  assert.equal(errorsAfter(entries, 2).length, 0)
})

test('latestState finds the newest HARNESS line, or done', () => {
  const entries = [
    e(0, 'log', 'HARNESS spec=a page=main index=1/2'),
    e(1, 'debug', '[ShadowTimers] noise'),
    e(2, 'log', 'HARNESS spec=b page=main index=2/2'),
  ]
  assert.deepEqual(latestState(entries), { spec: 'b', page: 'main', index: 2, total: 2 })
  assert.equal(latestState([...entries, e(3, 'log', 'HARNESS done')]), 'done')
  assert.equal(latestState([e(0, 'log', 'app ready')]), null)
  assert.equal(lastId(entries), 2)
  assert.equal(lastId([]), -1)
})
