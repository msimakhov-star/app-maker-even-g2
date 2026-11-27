// One way to keep state in a JSON file, shared by the Telegram store, the device list and the reminders.
// The point: a damaged file must never be overwritten by the next save, and a crash mid-write must
// never leave half a file.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** The parsed file, or undefined when there is none. A file that exists but cannot be read or parsed is
 * renamed to `<file>.corrupt-<timestamp>` (so the next save cannot destroy it), logged once, and
 * undefined is returned. The value is `unknown` on purpose: valid JSON can have any shape, so each caller
 * must check what it got. */
export function readJson(file: string, now: () => number = Date.now): unknown {
  let problem: string
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    problem = (e as Error).message
  }
  const aside = `${file}.corrupt-${now()}`
  try {
    renameSync(file, aside)
    console.error(`${file} cannot be used (${problem}); kept as ${aside}, starting empty`)
  } catch {
    console.error(`${file} cannot be used (${problem}) and could not be moved aside`)
  }
  return undefined
}

/** Writes via a temp file in the same directory and a rename, so readers see the old file or the new one. */
export function writeJsonAtomic(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(value))
  renameSync(tmp, file)
}
