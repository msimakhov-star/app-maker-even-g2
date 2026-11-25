import { test } from 'node:test'
import assert from 'node:assert/strict'
import { badRefs, fill, formatMmss, isTicked, refsIn, tickText, TICKED } from '../src/index.ts'

test('formatMmss', () => {
  assert.equal(formatMmss(90), '1:30')
  assert.equal(formatMmss(1500), '25:00')
  assert.equal(formatMmss(5), '0:05')
  assert.equal(formatMmss(0), '0:00')
  assert.equal(formatMmss(-3), '0:00')
})

test('refsIn returns key, prop and format', () => {
  assert.deepEqual(refsIn('{a} {b.left} {c.done} {d.length} {e:mmss}'), [
    { key: 'a' },
    { key: 'b', prop: 'left' },
    { key: 'c', prop: 'done' },
    { key: 'd', prop: 'length' },
    { key: 'e', format: 'mmss' },
  ])
  assert.deepEqual(refsIn('no refs { here } {1x}'), [])
})

test('badRefs finds brace groups that look like refs but are not valid', () => {
  assert.deepEqual(badRefs('{ok} {count:foo} {a.b} {x.left}'), ['{count:foo}', '{a.b}'])
  assert.deepEqual(badRefs('{ok} { spaced } {1}'), [])
})

test('fill: plain values, lists and unknown keys', () => {
  assert.equal(fill('Count: {count} {other}', { count: 3 }), 'Count: 3 {other}')
  assert.equal(fill('{items}', { items: ['milk', `${TICKED}eggs`] }), `milk, ${TICKED}eggs`)
})

test('fill: list counts', () => {
  const vars = { items: ['a', `${TICKED}b`, `${TICKED}c`] }
  assert.equal(fill('{items.length} {items.left} {items.done}', vars), '3 1 2')
  assert.equal(fill('{items.length}', { items: [] }), '0')
})

test('fill: :mmss on a number, and mismatches are left as they are', () => {
  assert.equal(fill('{t:mmss}', { t: 90 }), '1:30')
  assert.equal(fill('{t:mmss}', { t: 'x' }), '{t:mmss}')
  assert.equal(fill('{n.left}', { n: 4 }), '{n.left}')
})

test('tick helpers', () => {
  assert.equal(isTicked(`${TICKED}milk`), true)
  assert.equal(isTicked('milk'), false)
  assert.equal(tickText(`${TICKED}milk`), 'milk')
  assert.equal(tickText('milk'), 'milk')
})
