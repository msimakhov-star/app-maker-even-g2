// Turns a spoken request into a validated app spec.
//
// STUB: picks one of the hand-written examples by keyword so the glasses side
// can be built today. The real version (issue "Generate specs with Claude"):
//   1. send the request, spec.ts and LIMITS to Claude, ask for JSON only
//   2. validateSpec() the answer
//   3. on errors, send them back once for a repair, validate again
//   4. still invalid -> return the errors (never send a broken spec to the glasses)

import { EXAMPLES, validateSpec, type ValidationResult } from '@appmaker/shared'

const KEYWORDS: [RegExp, string][] = [
  [/push|count|rep/i, 'push-ups'],
  [/quiz|physics|flash|revise|study/i, 'physics-quiz'],
  [/late|telegram|group|tell/i, 'running-late'],
]

export async function generateSpec(request: string, _current?: unknown): Promise<ValidationResult> {
  const match = KEYWORDS.find(([re]) => re.test(request))?.[1] ?? 'push-ups'
  return validateSpec(EXAMPLES[match])
}
