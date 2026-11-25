import { TICKED, type StateValue } from './spec.ts'

// One definition of a valid reference: a name, then optionally .length/.left/.done or :mmss.
const REF_SOURCE = '([a-zA-Z_][a-zA-Z0-9_]*)(?:\\.(length|left|done)|:(mmss))?'
const REF = new RegExp(`\\{${REF_SOURCE}\\}`, 'g')
const VALID_REF = new RegExp(`^\\{${REF_SOURCE}\\}$`)
// Anything that looks like it was meant to be a reference.
const REF_LIKE = /\{[a-zA-Z_][^{}]*\}/g

export type RefProp = 'length' | 'left' | 'done'
export interface Ref {
  key: string
  prop?: RefProp
  format?: 'mmss'
}

export const isTicked = (item: string) => item.startsWith(TICKED)
/** The item text without the tick prefix. */
export const tickText = (item: string) => (isTicked(item) ? item.slice(TICKED.length) : item)

/** 90 gives 1:30, 5 gives 0:05. Negative and fractional values become whole seconds, at least 0. */
export function formatMmss(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Every valid reference in a template string. */
export function refsIn(template: string): Ref[] {
  return [...template.matchAll(REF)].map(m => ({
    key: m[1]!,
    ...(m[2] ? { prop: m[2] as RefProp } : {}),
    ...(m[3] ? { format: 'mmss' as const } : {}),
  }))
}

/** Brace groups that start like a reference but are not valid ones, e.g. {count:foo} or {a.b}.
 * Returned with their braces, so the validator can quote them. */
export function badRefs(template: string): string[] {
  return (template.match(REF_LIKE) ?? []).filter(g => !VALID_REF.test(g))
}

/** Replaces references with values from vars. Unknown keys, and references that do not
 * fit the value (.left on a number, :mmss on a string), are left as they are. */
export function fill(template: string, vars: Record<string, StateValue>): string {
  return template.replace(REF, (whole, key: string, prop?: RefProp, format?: string) => {
    if (!(key in vars)) return whole
    const v = vars[key]!
    if (prop) {
      if (!Array.isArray(v)) return whole
      if (prop === 'length') return String(v.length)
      const done = v.filter(isTicked).length
      return String(prop === 'done' ? done : v.length - done)
    }
    if (format) return typeof v === 'number' ? formatMmss(v) : whole
    return Array.isArray(v) ? v.join(', ') : String(v)
  })
}

export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length
}
