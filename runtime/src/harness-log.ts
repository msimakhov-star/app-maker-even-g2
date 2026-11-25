// The one machine-readable line the harness page prints per state, and its parser.
// Pure, so the page (browser) and sim-check (node) share it and a test can pin it.

export interface HarnessLine {
  spec: string
  page: string
  index: number
  total: number
}

/** Spec ids go into a space-separated line, so keep them to one safe token. */
export const slug = (s: string): string => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'spec'

export const formatHarnessLine = (l: HarnessLine): string =>
  `HARNESS spec=${slug(l.spec)} page=${slug(l.page)} index=${l.index}/${l.total}`

const LINE = /^HARNESS spec=(\S+) page=(\S+) index=(\d+)\/(\d+)$/

/** Returns null for anything that is not a state line (including `HARNESS done`). */
export function parseHarnessLine(text: string): HarnessLine | null {
  const m = LINE.exec(text.trim())
  return m ? { spec: m[1]!, page: m[2]!, index: Number(m[3]), total: Number(m[4]) } : null
}

export const HARNESS_DONE = 'HARNESS done'
