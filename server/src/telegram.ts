// Telegram connector: pair a chat with a device by code, then send and read.
// Uses the Bot API through fetch, token from TELEGRAM_BOT_TOKEN in server/.env.
// Text from telegram.read is returned to the glasses only. It must never reach an LLM.

import { randomInt } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readJson, writeJsonAtomic } from './json-file.js'

/** `code: 'not_paired'` lets the glasses offer pairing on the spot instead of failing (pairing at first use). */
export type ConnectorResult = { ok: boolean; text: string; code?: 'not_paired' }

// No 0, O, 1, I, L: they look alike on the glasses.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6
export const CODE_TTL_MS = 10 * 60 * 1000
export const API_TIMEOUT_MS = 10_000
export const READ_CAP = 200

const NO_TOKEN = 'Telegram is not set up on the server'
const NOT_PAIRED = 'Telegram is not paired with these glasses'
const API_FAIL = 'Telegram is not reachable right now'

type Store = { pairings: Record<string, number>; last: Record<string, string>; offset: number }

/** What the bot needs from reminders.ts. Injected, so telegram.ts never imports it (reminders imports telegram). */
export type ReminderHooks = {
  list(device: string): { id: string; text: string; due: number }[]
  cancel(device: string, id: string): boolean
}

export const HELP_TEXT =
  'This bot connects your G2 glasses to Telegram. Pairing starts on the glasses: when an app first needs Telegram it shows a code, and you send that code here.\n' +
  'Once paired: /reminders lists your waiting reminders, /cancel <n> cancels one, /unpair forgets this chat.'

export type TelegramDeps = {
  fetch: typeof fetch
  token: string | undefined
  file: string
  now: () => number
  pollSeconds: number
  /** For a network that intercepts telegram.org (a school filter replaces its certificate): every Bot API call
   * goes to this relay as { method, params } with an X-Relay-Key header, and the relay, outside that network,
   * calls Telegram and answers with Telegram's reply unchanged. Certificate checks are never turned off. */
  relay?: { url: string; key: string }
}

/** The relay is used only when both values are set, and only over https: the key travels in a header. */
export function relayFromEnv(env: Record<string, string | undefined>): TelegramDeps['relay'] {
  const url = env.TELEGRAM_RELAY_URL?.trim()
  const key = env.TELEGRAM_RELAY_KEY?.trim()
  if (!url || !key) return undefined
  if (!url.startsWith('https://')) {
    console.warn('[telegram] TELEGRAM_RELAY_URL must start with https://, so the relay is not used')
    return undefined
  }
  return { url, key }
}

// fileURLToPath, not .pathname: a repo path with a space (e.g. "Claude Code Projects") becomes "%20" in
// .pathname, so the pairing store was written to a folder that does not exist and no pairing was kept.
const defaultFile = fileURLToPath(new URL('../data/telegram.json', import.meta.url))

export function makeTelegram(over: Partial<TelegramDeps> = {}) {
  const deps: TelegramDeps = {
    fetch: (...a) => fetch(...a),
    token: process.env.TELEGRAM_BOT_TOKEN,
    file: defaultFile,
    now: Date.now,
    pollSeconds: 5,
    ...over,
  }
  const pending = new Map<string, { deviceId: string; expires: number }>()
  let polling: Promise<void> | null = null
  let stopping = false
  let warnedConflict = false
  let hooks: ReminderHooks | undefined
  let botUsername: string | undefined

  // --- storage: the one place that maps a device to a chat.
  function load(): Store {
    const s = (readJson(deps.file, deps.now) ?? {}) as Partial<Store>
    return { pairings: s.pairings ?? {}, last: s.last ?? {}, offset: s.offset ?? 0 }
  }
  function save(s: Store) {
    writeJsonAtomic(deps.file, s)
  }
  /** The chat paired with this device. */
  function chatFor(deviceId: string): number | undefined {
    return load().pairings[deviceId]
  }

  // --- Bot API
  async function api(method: string, body: Record<string, unknown>): Promise<unknown> {
    const r = deps.relay
    const res = await deps.fetch(r ? r.url : `https://api.telegram.org/bot${deps.token}/${method}`, {
      method: 'POST',
      headers: r ? { 'Content-Type': 'application/json', 'X-Relay-Key': r.key } : { 'Content-Type': 'application/json' },
      body: JSON.stringify(r ? { method, params: body } : body),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
    const j = (await res.json()) as { ok?: boolean; result?: unknown }
    if (!res.ok || !j.ok) throw new Error(`telegram ${method} failed (${res.status})`)
    return j.result
  }

  type Update = { update_id: number; message?: { text?: string; chat: { id: number } } }

  /** Fetch new updates once, record the last text per chat, answer pairing codes. */
  async function drain(timeout: number) {
    const store = load()
    const updates = (await api('getUpdates', {
      offset: store.offset,
      timeout,
      allowed_updates: ['message'],
    })) as Update[]
    if (!updates.length) return
    const now = deps.now()
    for (const u of updates) {
      store.offset = Math.max(store.offset, u.update_id + 1)
      const m = u.message
      if (!m || typeof m.text !== 'string') continue
      const word = m.text.trim().split(/\s+/).pop()!.toUpperCase()
      const p = pending.get(word)
      if (p && p.expires > now) {
        store.pairings[p.deviceId] = m.chat.id
        pending.delete(word)
        save(store)
        await api('sendMessage', { chat_id: m.chat.id, text: 'Paired with your glasses' }).catch(() => {})
        continue
      }
      const cmd = /^\/([A-Za-z_]+)(?:@\S+)?(?:\s+(.*))?$/s.exec(m.text.trim())
      if (cmd) {
        // Commands are answered here and never stored, so telegram.read cannot return them.
        const reply = answer(store, m.chat.id, cmd[1]!.toLowerCase(), (cmd[2] ?? '').trim())
        save(store)
        await api('sendMessage', { chat_id: m.chat.id, text: reply }).catch(() => {})
        continue
      }
      store.last[String(m.chat.id)] = m.text
    }
    save(store)
  }

  const dueText = (due: number) => {
    const mins = Math.max(0, Math.round((due - deps.now()) / 60_000))
    return `in ${mins} min, ${new Date(due).toISOString().slice(11, 16)} UTC`
  }

  /** Plain-text answer to a command. No model call: connector text never reaches an LLM. */
  function answer(store: Store, chat: number, cmd: string, arg: string): string {
    const devices = Object.entries(store.pairings)
      .filter(([, c]) => c === chat)
      .map(([d]) => d)
    if (!devices.length) return HELP_TEXT
    const mine = () =>
      devices
        .flatMap(device => (hooks?.list(device) ?? []).map(r => ({ ...r, device })))
        .sort((a, b) => a.due - b.due)
    if (cmd === 'reminders') {
      const list = mine()
      if (!list.length) return 'No reminders waiting.'
      return list.map((r, i) => `${i + 1}. ${r.text} (${dueText(r.due)})`).join('\n')
    }
    if (cmd === 'cancel') {
      const list = mine()
      const n = /^\d+$/.test(arg) ? Number(arg) : 0
      const r = list[n - 1]
      if (!r) return list.length ? `Send /cancel and a number from 1 to ${list.length}. See /reminders.` : 'No reminders waiting.'
      return hooks?.cancel(r.device, r.id) ? `Cancelled: ${r.text}` : 'That reminder is already gone.'
    }
    if (cmd === 'unpair') {
      const list = mine()
      for (const r of list) hooks?.cancel(r.device, r.id)
      for (const d of devices) delete store.pairings[d]
      delete store.last[String(chat)]
      const extra = list.length ? ` ${list.length} waiting reminder${list.length === 1 ? '' : 's'} cancelled.` : ''
      return `Unpaired. The glasses will ask to pair again next time.${extra}`
    }
    return HELP_TEXT
  }

  function prune() {
    const now = deps.now()
    for (const [c, p] of pending) if (p.expires <= now) pending.delete(c)
  }

  function startPolling() {
    if (polling) return
    polling = (async () => {
      // Yield first. With nothing to poll the loop ends at once, and without this yield its `finally`
      // (polling = null) runs before this assignment, so `polling` kept a settled promise and every later
      // pair() skipped the poller: on a server started with no paired chat, no pairing code ever arrived.
      await Promise.resolve()
      try {
        for (prune(); pending.size || (!stopping && Object.keys(load().pairings).length); prune()) {
          try {
            await drain(deps.pollSeconds)
          } catch (e) {
            // 409: another server is polling the same bot token, and the two take each other's messages.
            if (!warnedConflict && /\(409\)/.test((e as Error).message)) {
              warnedConflict = true
              console.warn('[telegram] another server is polling this bot token: run only one server per bot')
            }
            await new Promise(r => setTimeout(r, 2000))
          }
        }
      } finally {
        polling = null
        stopping = false
      }
    })()
  }

  return {
    /** Make a pairing code for a device. Starts the poller. */
    async pair(deviceId: string): Promise<{ ok: true; code: string; botUsername: string } | { ok: false; error: string }> {
      if (!deps.token) return { ok: false, error: NO_TOKEN }
      try {
        botUsername ??= ((await api('getMe', {})) as { username: string }).username
      } catch {
        return { ok: false, error: API_FAIL }
      }
      prune()
      for (const [c, p] of pending) if (p.deviceId === deviceId) pending.delete(c)
      let code: string
      do {
        code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
      } while (pending.has(code))
      pending.set(code, { deviceId, expires: deps.now() + CODE_TTL_MS })
      startPolling()
      return { ok: true, code, botUsername }
    },

    status(deviceId: string): { paired: boolean } {
      return { paired: chatFor(deviceId) !== undefined }
    },

    async send(args: Record<string, string>, deviceId: string): Promise<ConnectorResult> {
      if (!deps.token) return { ok: false, text: NO_TOKEN }
      const chat = chatFor(deviceId)
      if (chat === undefined) return { ok: false, text: NOT_PAIRED, code: 'not_paired' }
      const text = typeof args.text === 'string' ? args.text.trim() : ''
      if (!text) return { ok: false, text: 'Nothing to send' }
      try {
        await api('sendMessage', { chat_id: chat, text })
        return { ok: true, text: 'Sent' }
      } catch {
        return { ok: false, text: API_FAIL }
      }
    },

    async read(_args: Record<string, string>, deviceId: string): Promise<ConnectorResult> {
      if (!deps.token) return { ok: false, text: NO_TOKEN }
      const chat = chatFor(deviceId)
      if (chat === undefined) return { ok: false, text: NOT_PAIRED, code: 'not_paired' }
      try {
        if (!polling) await drain(0) // the poller keeps the store fresh while it runs
      } catch {
        return { ok: false, text: API_FAIL }
      }
      const last = load().last[String(chat)]
      if (!last) return { ok: true, text: 'No messages yet' }
      return { ok: true, text: last.length > READ_CAP ? last.slice(0, READ_CAP - 1) + '…' : last }
    },

    /** Wire in reminders (list and cancel by device). Set once at startup. */
    attachReminders(h: ReminderHooks) {
      hooks = h
    },

    /** Server start: listen for commands if a chat is already paired. Does nothing without a token. */
    start() {
      if (deps.token) startPolling()
    },

    /** Ask the poller to stop after its current poll; resolves when it has. Also the test helper. */
    idle: async () => {
      if (polling) stopping = true
      await polling
    },
  }
}

export const telegram = makeTelegram({ relay: relayFromEnv(process.env) })
