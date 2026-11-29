import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyGraphs, graphsFlag, LOOK } from '../src/host/look.ts'
import { SWITCHES } from '../src/host/pixel/numbers.ts'

/** Runs `f` with the switches as built, and puts them back after, so no other test sees the change. */
function isolated(f: () => void) {
  const sw = { ...SWITCHES }, look = { ...LOOK }
  try {
    f()
  } finally {
    Object.assign(SWITCHES, sw)
    Object.assign(LOOK, look)
  }
}

test('review #150 point 4: ?graphs= is read from the URL; anything else is on', () => {
  assert.equal(graphsFlag(''), 'on')
  assert.equal(graphsFlag('?graphs=off'), 'off')
  assert.equal(graphsFlag('?start=x&graphs=static'), 'static')
  assert.equal(graphsFlag('?graphs=loud'), 'on')
})

test('review #150 point 4: static drops the ring, the scoreboard and the draw-in; off drops every tile and the style', () => {
  isolated(() => {
    applyGraphs('on')
    assert.deepEqual([SWITCHES.numbers, SWITCHES.timerRing, SWITCHES.scoreboard, LOOK.animate, LOOK.style], [true, true, true, true, true])
    applyGraphs('static')
    assert.deepEqual([SWITCHES.numbers, SWITCHES.timerRing, SWITCHES.scoreboard, LOOK.animate, LOOK.style], [true, false, false, false, true])
  })
  isolated(() => {
    applyGraphs('off')
    assert.deepEqual([SWITCHES.numbers, SWITCHES.timerRing, SWITCHES.scoreboard, LOOK.animate, LOOK.style], [false, false, false, false, false])
  })
  assert.equal(SWITCHES.timerRing, true, 'put back')
})
