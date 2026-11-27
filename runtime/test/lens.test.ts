// The lens on the phone page mirrors the glasses through the same renderer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Page } from '@appmaker/shared'
import { lensBoxes } from '../src/lens.ts'

test('text and list boxes keep their glasses position, order and content', () => {
  const page: Page = {
    containers: [
      { id: 'items', type: 'list', itemsFrom: 'items', input: true, x: 0, y: 60, w: 576, h: 228 },
      { id: 'title', type: 'text', text: 'Count {n}', x: 0, y: 0, w: 576, h: 60 },
    ],
  } as Page
  const boxes = lensBoxes({ page, state: { n: 3, items: ['milk', 'eggs'] } })
  assert.equal(boxes.length, 2)
  assert.deepEqual(boxes[0], { x: 0, y: 0, w: 576, h: 60, input: false, kind: 'text', lines: ['Count 3'] })
  assert.equal(boxes[1]!.kind, 'list')
  assert.equal(boxes[1]!.input, true)
  assert.deepEqual(boxes[1]!.lines.length, 2)
})

test('containers without a layout share the screen in equal slots', () => {
  const page = { containers: [{ id: 'a', type: 'text', text: 'A' }, { id: 'b', type: 'text', text: 'B' }] } as Page
  const [a, b] = lensBoxes({ page })
  assert.deepEqual([a!.y, a!.h, b!.y, b!.h], [0, 144, 144, 144])
})
