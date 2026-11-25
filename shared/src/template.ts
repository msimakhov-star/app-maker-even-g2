import type { StateValue } from './spec.ts'

const REF = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g

/** Names referenced as {key} in a template string. */
export function refsIn(template: string): string[] {
  return [...template.matchAll(REF)].map(m => m[1]!)
}

/** Replaces {key} with the value from vars. Unknown keys are left as they are. */
export function fill(template: string, vars: Record<string, StateValue>): string {
  return template.replace(REF, (whole, key: string) => (key in vars ? String(vars[key]) : whole))
}

export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length
}
