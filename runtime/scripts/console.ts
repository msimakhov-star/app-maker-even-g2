// Reading the simulator's GET /api/console output. Pure, so it is tested without a simulator.

import { HARNESS_DONE, parseHarnessLine, type HarnessLine } from '../src/harness-log.ts'

export interface ConsoleEntry {
  id: number
  level: string
  message: string
}

/** Entries after `afterId` that are real errors (level "error"). Warnings never fail a run. */
export const errorsAfter = (entries: ConsoleEntry[], afterId: number): ConsoleEntry[] =>
  entries.filter(e => e.id > afterId && e.level === 'error')

/** The newest HARNESS state line, or 'done' once the last spec has been passed. */
export function latestState(entries: ConsoleEntry[]): HarnessLine | 'done' | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const message = entries[i]!.message.trim()
    if (message === HARNESS_DONE) return 'done'
    const line = parseHarnessLine(message)
    if (line) return line
  }
  return null
}

export const lastId = (entries: ConsoleEntry[]): number => entries.reduce((m, e) => Math.max(m, e.id), -1)
