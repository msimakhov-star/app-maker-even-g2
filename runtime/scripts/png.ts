// Minimal PNG reader for simulator screenshots, so sim-check needs no image dependency.
// Handles 8-bit grey, grey+alpha, RGB and RGBA, non-interlaced (what the simulator writes).

import { inflateSync } from 'node:zlib'

export interface Rgba {
  width: number
  height: number
  /** width * height * 4 bytes, straight (not premultiplied) alpha */
  data: Uint8Array
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 }

export function decodePng(png: Buffer): Rgba {
  if (png.length < 8 || !png.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG')
  let width = 0
  let height = 0
  let colorType = -1
  const idat: Buffer[] = []
  for (let pos = 8; pos + 8 <= png.length; ) {
    const len = png.readUInt32BE(pos)
    const type = png.toString('latin1', pos + 4, pos + 8)
    const body = png.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      if (body[8] !== 8) throw new Error(`unsupported bit depth ${body[8]}`)
      colorType = body[9]!
      if (body[12] !== 0) throw new Error('interlaced PNG not supported')
    } else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  const channels = CHANNELS[colorType]
  if (!channels) throw new Error(`unsupported color type ${colorType}`)

  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  if (raw.length < height * (stride + 1)) throw new Error('truncated PNG data')
  const rows = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const src = y * (stride + 1) + 1
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? rows[y * stride + x - channels]! : 0
      const b = y > 0 ? rows[(y - 1) * stride + x]! : 0
      const c = x >= channels && y > 0 ? rows[(y - 1) * stride + x - channels]! : 0
      let add = 0
      if (filter === 1) add = a
      else if (filter === 2) add = b
      else if (filter === 3) add = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else if (filter !== 0) throw new Error(`bad PNG filter ${filter}`)
      rows[y * stride + x] = (raw[src + x]! + add) & 0xff
    }
  }

  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const s = i * channels
    const [r, g, b, a] =
      channels === 4 ? [rows[s]!, rows[s + 1]!, rows[s + 2]!, rows[s + 3]!]
      : channels === 3 ? [rows[s]!, rows[s + 1]!, rows[s + 2]!, 255]
      : channels === 2 ? [rows[s]!, rows[s]!, rows[s]!, rows[s + 1]!]
      : [rows[s]!, rows[s]!, rows[s]!, 255]
    data.set([r, g, b, a], i * 4)
  }
  return { width, height, data }
}

/** Pixels that are visibly lit once composited on black: the display is dark when empty.
 * `threshold` is the brightest channel (0 to 255) a pixel needs to count. */
export function countLitPixels(png: Buffer, threshold = 40): number {
  const { data } = decodePng(png)
  let lit = 0
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255
    if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) * a > threshold) lit++
  }
  return lit
}
