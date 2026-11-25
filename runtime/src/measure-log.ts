// Lines the measure page prints, their parser, and the statistics over them.
// Pure, so the page (browser) and measure-redraw (node) share it and a test pins it.

export type Method = 'upgrade' | 'rebuild'

/** One finished method: N timings in ms and the list selection before and after the changes. */
export interface MeasureResult {
  method: Method
  ms: number[]
  selBefore: number | null
  selAfter: number | null
}

/** The page asks the script for one input. A swipe down moves the list selection and sends no
 * event; a tap makes the list report its selected row (the probe). */
export interface MeasureStep {
  method: Method
  step: 'down' | 'probe_before' | 'probe_after'
}

export const MEASURE_DONE = 'MEASURE done'

export const formatResult = (r: MeasureResult): string => `MEASURE ${JSON.stringify(r)}`
export const formatStep = (s: MeasureStep): string => `MEASURE_STEP ${JSON.stringify(s)}`

const json = (text: string, prefix: string): unknown => {
  const t = text.trim()
  if (!t.startsWith(prefix + ' {')) return null
  try {
    return JSON.parse(t.slice(prefix.length + 1))
  } catch {
    return null
  }
}

const isMethod = (m: unknown): m is Method => m === 'upgrade' || m === 'rebuild'
const isIndex = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isInteger(v))

export function parseResult(text: string): MeasureResult | null {
  const v = json(text, 'MEASURE') as Partial<MeasureResult> | null
  if (!v || !isMethod(v.method) || !Array.isArray(v.ms) || !v.ms.every(x => typeof x === 'number' && Number.isFinite(x))) return null
  if (!isIndex(v.selBefore) || !isIndex(v.selAfter)) return null
  return { method: v.method, ms: v.ms, selBefore: v.selBefore, selAfter: v.selAfter }
}

export function parseStep(text: string): MeasureStep | null {
  const v = json(text, 'MEASURE_STEP') as Partial<MeasureStep> | null
  if (!v || !isMethod(v.method) || (v.step !== 'down' && v.step !== 'probe_before' && v.step !== 'probe_after')) return null
  return { method: v.method, step: v.step }
}

/** Nearest-rank percentile (p in 0..100) of a non-empty list. */
export function percentile(values: number[], p: number): number {
  if (!values.length) throw new Error('percentile of an empty list')
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.ceil((p / 100) * sorted.length)
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!
}

export const summarize = (ms: number[]) => ({
  n: ms.length,
  median: percentile(ms, 50),
  p90: percentile(ms, 90),
  max: Math.max(...ms),
})

/** What the selection did across the changes. Null indexes mean the event never came. */
export function selectionVerdict(r: MeasureResult): string {
  if (r.selBefore === null || r.selAfter === null) return 'unknown (no list event)'
  if (r.selBefore === 0) return 'not testable (selection never moved off row 0)'
  return r.selAfter === r.selBefore ? `kept (row ${r.selBefore})` : `reset (row ${r.selBefore} -> row ${r.selAfter})`
}
