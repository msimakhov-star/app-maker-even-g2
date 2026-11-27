// telegram.remind (issue #17): "remind me in 10 minutes" with the app closed.
// The glasses cannot run anything in the background, so the SERVER keeps the reminder and sends
// it to the paired Telegram chat when it is due. Kept in server/data/reminders.json, so a restart
// still delivers it (late, if the server was down at the time).

import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { LIMITS } from '@appmaker/shared'
import { readJson, writeJsonAtomic } from './json-file.js'

export type ConnectorResult = { ok: boolean; text: string; code?: 'not_paired' }

export interface Reminder {
  id: string
  device: string
  text: string
  /** Epoch ms. */
  due: number
}

export interface ReminderDeps {
  /** telegram.send: the only way a reminder leaves the server. */
  send(args: Record<string, string>, device: string): Promise<ConnectorResult>
  /** Whether this device has a Telegram chat. Checked up front, so the wearer hears it now, not never. */
  paired(device: string): boolean
  file?: string
  now: () => number
  /** Injected so tests control time. Returns a cancel function. */
  later(run: () => void, ms: number): () => void
  maxPerDevice: number
  /** Pending reminders across all devices: stops one client from filling the disk file and the timers. */
  maxTotal: number
  retryMs: number
}

const defaultFile = fileURLToPath(new URL('../data/reminders.json', import.meta.url))

export function makeReminders(over: Partial<ReminderDeps> & Pick<ReminderDeps, 'send' | 'paired'>) {
  const deps: ReminderDeps = {
    file: defaultFile,
    now: Date.now,
    later: (run, ms) => {
      const t = setTimeout(run, ms)
      t.unref() // a pending reminder never keeps a test or a shutdown waiting
      return () => clearTimeout(t)
    },
    maxPerDevice: 20,
    maxTotal: 500,
    retryMs: 60_000,
    ...over,
  }
  const pending = new Map<string, Reminder>()
  const timers = new Map<string, () => void>()

  function save() {
    if (!deps.file) return
    writeJsonAtomic(deps.file, [...pending.values()])
  }

  function schedule(r: Reminder, tries = 0) {
    timers.get(r.id)?.()
    timers.set(
      r.id,
      deps.later(() => void fire(r, tries), Math.max(0, r.due - deps.now())),
    )
  }

  async function fire(r: Reminder, tries: number) {
    const result = await deps.send({ text: `Reminder: ${r.text}` }, r.device).catch(() => ({ ok: false, text: '' }))
    // One retry a minute later (Telegram briefly down, say), then give up: a reminder an hour late is noise.
    if (!result.ok && tries === 0) return schedule({ ...r, due: deps.now() + deps.retryMs }, 1)
    pending.delete(r.id)
    timers.delete(r.id)
    // Runs inside a timer: a failing save (disk full) must not become an unhandled rejection that kills the server.
    try {
      save()
    } catch (e) {
      console.error(`reminders could not be saved: ${(e as Error).message}`)
    }
  }

  return {
    /** Loads saved reminders and schedules them. Call once at server start. */
    start() {
      if (!deps.file) return
      const saved = readJson(deps.file)
      for (const r of Array.isArray(saved) ? saved : [])
        // A file written before device became required has none: such a reminder has no chat to go to, so it is dropped.
        if (typeof r?.id === 'string' && typeof r.device === 'string' && typeof r.text === 'string' && typeof r.due === 'number')
          pending.set(r.id, { id: r.id, device: r.device, text: r.text, due: r.due })
      for (const r of pending.values()) schedule(r)
    },

    async remind(args: Record<string, string>, device: string): Promise<ConnectorResult> {
      const minutes = Number((args.minutes ?? '').trim())
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > LIMITS.remindMinutes)
        return { ok: false, text: `Pick 1 to ${LIMITS.remindMinutes} minutes` }
      const text = (args.text ?? '').trim().slice(0, LIMITS.remindChars)
      if (!text) return { ok: false, text: 'Nothing to remind you of' }
      // code lets the glasses open the pairing screen on the spot (pairing at first use, #50).
      if (!deps.paired(device)) return { ok: false, text: 'Pair Telegram first, then try again', code: 'not_paired' }
      const mine = [...pending.values()].filter(r => r.device === device).length
      if (mine >= deps.maxPerDevice) return { ok: false, text: `You already have ${mine} reminders waiting` }
      if (pending.size >= deps.maxTotal) return { ok: false, text: 'Too many reminders waiting, try again later' }
      const r: Reminder = { id: randomBytes(6).toString('hex'), device, text, due: deps.now() + minutes * 60_000 }
      pending.set(r.id, r)
      save()
      schedule(r)
      return { ok: true, text: `Reminder in ${minutes} min, on Telegram` }
    },

    /** This device's waiting reminders, soonest first (for the Telegram /reminders command). */
    forDevice: (device: string) => [...pending.values()].filter(r => r.device === device).sort((a, b) => a.due - b.due),

    /** Drops a waiting reminder of this device. False if it is not there (already sent or cancelled). */
    cancel(device: string, id: string): boolean {
      const r = pending.get(id)
      if (!r || r.device !== device) return false
      timers.get(id)?.()
      timers.delete(id)
      pending.delete(id)
      save()
      return true
    },

    /** For tests and the status line. */
    pending: () => [...pending.values()],
  }
}
