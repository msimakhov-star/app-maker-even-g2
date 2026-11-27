// The card layout every host screen uses (host/card.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMITS, type Container } from '@appmaker/shared'
import { card, cached, GRID, LIST_ROW_H, LIST_W, LIST_X, lineY, SEP, TONE } from '../src/host/card.ts'
import { renderPage } from '../src/render.ts'
import { homeCard } from '../src/screens/home.ts'

const byId = (cs: Container[], id: string) => cs.find(c => c.id === id)!
const onGrid = (y: number) => (y - GRID.top) % GRID.pitch === 0

test('title, status, body and gesture line sit on the line grid inside x 16 to 560', () => {
  const c = card({ title: 'App Maker', status: '3 apps', body: [{ text: 'one' }, { text: 'two\nthree' }], footer: ['tap: go', 'double-tap: exit'] })
  const cs = c.page.containers
  assert.deepEqual(cs.map(x => x.id), ['title', 'status', 'b0', 'b1', 'footer'])
  for (const x of cs) {
    assert.ok(onGrid(x.y!), `${x.id} y ${x.y}`)
    assert.ok(x.x! >= GRID.left && x.x! + x.w! <= GRID.right, `${x.id} x`)
    assert.ok(x.y! + x.h! <= LIMITS.screenHeight, `${x.id} bottom`)
  }
  assert.equal(byId(cs, 'title').y, lineY(0))
  assert.equal(byId(cs, 'status').y, lineY(0))
  assert.equal(byId(cs, 'status').x! + byId(cs, 'status').w!, GRID.right)
  assert.ok(byId(cs, 'title').x! + byId(cs, 'title').w! < byId(cs, 'status').x!)
  assert.equal(byId(cs, 'b0').y, lineY(2))
  assert.equal(byId(cs, 'b1').y, lineY(4)) // one empty line between blocks
  assert.equal(byId(cs, 'b1').y! + byId(cs, 'b1').h!, lineY(9) + 2) // the last block fills the body
  assert.equal(byId(cs, 'footer').y, lineY(9))
  assert.equal((byId(cs, 'footer') as { text: string }).text, `tap: go${SEP}double-tap: exit`)
  assert.equal(c.padding, 0)
})

test('tones: title and status dim, body strong unless told, gesture line faint, never 0', () => {
  const c = card({ title: 'T', status: 's', body: [{ text: 'a' }, { text: 'b', tone: TONE.dim }], footer: ['x'] })
  assert.deepEqual(c.tones, { title: 2, status: 2, b0: 4, b1: 2, footer: 1 })
  assert.ok(Object.values(c.tones).every(t => t > 0))
})

test('exactly one input container: the title on a text card, the list on a list card', () => {
  const text = card({ title: 'T', body: [{ text: 'a' }], footer: ['x'] })
  assert.deepEqual(text.page.containers.filter(c => c.input).map(c => c.id), ['title'])
  const list = card({ title: 'T', body: [{ list: ['a', 'b'], at: 1 }], footer: ['x'] })
  assert.deepEqual(list.page.containers.filter(c => c.input).map(c => c.id), ['b0'])
})

test('a list keeps clear of the screen edges (issue #88) and of the gesture line', () => {
  const l = card({ title: 'T', body: [{ list: ['a'], at: 1 }], footer: ['x'] }).page.containers.find(c => c.type === 'list')!
  assert.equal(l.x, LIST_X)
  assert.equal(l.w, LIST_W)
  assert.ok(l.x! > 0 && l.x! + l.w! < LIMITS.screenWidth)
  assert.ok(l.y! + l.h! <= lineY(GRID.footer))
})

test('more than 8 containers, a body that runs over, or two lists are refused', () => {
  const many = Array.from({ length: 7 }, () => ({ text: 'x', lines: 1, gap: 0 }))
  assert.throws(() => card({ title: 'T', status: 's', body: many, footer: ['x'] }), /containers/)
  assert.throws(() => card({ title: 'T', body: [{ text: 'a', lines: 6 }, { text: 'b', lines: 2 }] }), /runs over/)
  assert.throws(() => card({ title: 'T', body: [{ list: ['a'] }, { list: ['b'] }] }), /one list/)
})

test('a long title and status are cut to one line', () => {
  const c = card({ title: 'x'.repeat(100), status: 'y'.repeat(100), body: [] })
  assert.ok((byId(c.page.containers, 'title') as { text: string }).text.length <= 40)
  assert.ok((byId(c.page.containers, 'status') as { text: string }).text.length <= 12)
})

test('home: both variants fit the device limits and render with their tones', () => {
  for (const saved of [0, 1, 7]) {
    const c = homeCard(saved)
    assert.ok(c.page.containers.length <= LIMITS.containersPerPage)
    assert.equal(c.page.containers.filter(x => x.input).length, 1)
    assert.ok(c.page.containers.every(x => x.type === 'text')) // D15: home is a text page
    const r = renderPage(c.page, {}, [], c)
    assert.ok(r.textObject.every(t => t.textColor !== undefined && t.textColor > 0 && t.paddingLength === 0))
    assert.ok(r.textObject.reduce((n, t) => n + t.content!.length, 0) <= LIMITS.pageChars)
    const footer = r.textObject.find(t => t.containerName === 'footer')!.content!
    assert.ok(footer.length <= 60, footer)
    assert.match(footer, saved ? /tap: my apps/ : /tap: example apps/)
  }
})

test('cached hands back the same Page while its inputs are the same', () => {
  const draw = cached(homeCard)
  assert.equal(draw(1).page, draw(1).page)
  assert.notEqual(draw(1).page, draw(2).page)
})

test('a short list is only as tall as its rows, so it is not drawn centred far below the title', () => {
  const l = (n: number) => card({ title: 'T', body: [{ list: Array.from({ length: n }, (_, i) => `r${i}`), at: 1 }] }).page.containers[1]!
  assert.equal(l(2).h, 2 * LIST_ROW_H)
  assert.equal(l(20).y! + l(20).h!, lineY(GRID.footer) - 4)
})

test('every host message card stays inside the body with worst-case text', () => {
  const long = 'x '.repeat(80)
  const c = card({
    title: "Can't build that",
    body: [{ text: long, lines: 4 }, { text: `Closest I can make: "${'y'.repeat(30)}"` }],
    footer: ['tap: use the closest', 'double-tap: back'],
  })
  assert.ok(c.page.containers.length <= LIMITS.containersPerPage)
})
