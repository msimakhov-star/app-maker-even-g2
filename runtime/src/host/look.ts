// How made apps look, switchable when the app starts, without a new build (review of #150): if real
// glasses lag on demo day, the QR code's URL gets ?graphs=static or ?graphs=off. Read once in main.ts
// (and harness.ts), before the first draw.
import { SWITCHES } from './pixel/numbers.ts'

export const LOOK = {
  /** The card style for made apps (host/app-style.ts). Off draws every made app as before #144. */
  style: true,
  /** A new tile draws in over DRAW_IN's frames (about half a second on glass at an estimated
   * 170-200 ms a write; never on a tap or a tick). Off: every tile is one write, drawn complete. */
  animate: true,
}

/**
 * - `on` (no flag): everything as built.
 * - `static`: no timer ring, no scoreboard, no draw-in. A number is still a tile, one write per change.
 * - `off`: no image writes at all and no card style: made apps draw as they did before #132.
 */
export type Graphs = 'on' | 'static' | 'off'

export function graphsFlag(search: string): Graphs {
  const v = new URLSearchParams(search).get('graphs')
  return v === 'off' || v === 'static' ? v : 'on'
}

/** Sets the switches for `graphs`. Only ever turns things off, so 'on' changes nothing. */
export function applyGraphs(graphs: Graphs): void {
  if (graphs === 'on') return
  SWITCHES.timerRing = false
  SWITCHES.scoreboard = false
  LOOK.animate = false
  if (graphs === 'static') return
  SWITCHES.numbers = false
  LOOK.style = false
}
