import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { countLitPixels, decodePng } from '../scripts/png.ts'
import { formatHarnessLine, parseHarnessLine, slug } from '../src/harness-log.ts'

function crc32(buf: Buffer): number {
  let c = ~0
  for (const byte of buf) {
    c ^= byte
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(4)
  head.writeUInt32BE(body.length)
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), body])
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(typed))
  return Buffer.concat([head, typed, tail])
}

/** An RGBA PNG; `filter` is applied to every row so the unfilter paths are covered. */
function rgbaPng(w: number, h: number, pixel: (x: number, y: number) => number[], filter = 0): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const stride = w * 4
  const px = Buffer.alloc(h * stride)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(pixel(x, y), y * stride + x * 4)
  const rows: number[] = []
  for (let y = 0; y < h; y++) {
    rows.push(filter)
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? px[y * stride + x - 4]! : 0
      const b = y > 0 ? px[(y - 1) * stride + x]! : 0
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4]! : 0
      const pred =
        filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth(a, b, c) : 0
      rows.push((px[y * stride + x]! - pred) & 0xff)
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

test('a blank screen has no lit pixels, also when it is opaque black or fully transparent', () => {
  assert.equal(countLitPixels(rgbaPng(8, 4, () => [0, 0, 0, 255])), 0)
  assert.equal(countLitPixels(rgbaPng(8, 4, () => [0, 255, 0, 0])), 0, 'green but transparent composites to black')
})

test('counts green pixels, and weighs them by alpha', () => {
  const half = (x: number) => (x < 3 ? [0, 255, 0, 255] : [0, 255, 0, 10])
  assert.equal(countLitPixels(rgbaPng(8, 2, half)), 6)
})

test('every PNG row filter decodes to the same pixels', () => {
  const pixel = (x: number, y: number) => [x * 30, y * 50, (x + y) * 10, 255]
  const plain = decodePng(rgbaPng(6, 5, pixel, 0)).data
  for (const f of [1, 2, 3, 4]) assert.deepEqual(decodePng(rgbaPng(6, 5, pixel, f)).data, plain, `filter ${f}`)
  assert.deepEqual([...plain.slice(0, 4)], [0, 0, 0, 255])
})

test('rejects things that are not PNGs', () => {
  assert.throws(() => decodePng(Buffer.from('hello world')), /not a PNG/)
})

test('harness line round-trips and ignores other output', () => {
  const line = formatHarnessLine({ spec: 'example-push-ups', page: 'main', index: 2, total: 9 })
  assert.equal(line, 'HARNESS spec=example-push-ups page=main index=2/9')
  assert.deepEqual(parseHarnessLine(line), { spec: 'example-push-ups', page: 'main', index: 2, total: 9 })
  assert.equal(parseHarnessLine('HARNESS done'), null)
  assert.equal(parseHarnessLine('app ready'), null)
  assert.equal(slug('a b/c'), 'a-b-c')
})
