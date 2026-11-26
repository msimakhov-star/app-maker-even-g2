// Telegram connector: pair a chat with a device by code, then send and read.
// Uses the Bot API through fetch, token from TELEGRAM_BOT_TOKEN in server/.env.
// Text from telegram.read is returned to the glasses only. It must never reach an LLM.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomInt } from 'node:crypto'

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

export type TelegramDeps = {
  fetch: typeof fetch
  token: string | undefined
  file: string
  now: () => number
  pollSeconds: number
}

const defaultFile = new URL('../data/telegram.json', import.meta.url).pathname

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
  let botUsername: string | undefined

  // --- storage: the one place that maps a device to a chat. Issue #15 swaps deviceId for the device secret here.
  function load(): Store {
    try {
      const s = JSON.parse(readFileSync(deps.file, 'utf8')) as Partial<Store>
      return { pairings: s.pairings ?? {}, last: s.last ?? {}, offset: s.offset ?? 0 }
    } catch {
      return { pairings: {}, last: {}, offset: 0 }
    }
  }
  function save(s: Store) {
    mkdirSync(dirname(deps.file), { recursive: true })
    writeFileSync(deps.file, JSON.stringify(s))
  }
  /** The chat paired with this device. Without a deviceId, the only pairing if there is exactly one. */
  function chatFor(deviceId?: string): number | undefined {
    const { pairings } = load()
    if (deviceId) return pairings[deviceId]
    const all = Object.values(pairings)
    return all.length === 1 ? all[0] : undefined
  }

  // --- Bot API
  async function api(method: string, body: Record<string, unknown>): Promise<unknown> {
    const res = await deps.fetch(`https://api.telegram.org/bot${deps.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
    const j = (await res.json()) as { ok?: boolean; result?: unknown }
    if (!res.ok || !j.ok) throw new Error(`telegram ${method} failed`)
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
      store.last[String(m.chat.id)] = m.text
      const word = m.text.trim().split(/\s+/).pop()!.toUpperCase()
      const p = pending.get(word)
      if (p && p.expires > now) {
        store.pairings[p.deviceId] = m.chat.id
        pending.delete(word)
        save(store)
        await api('sendMessage', { chat_id: m.chat.id, text: 'Paired with your glasses' }).catch(() => {})
      }
    }
    save(store)
  }

  function prune() {
    const now = deps.now()
    for (const [c, p] of pending) if (p.expires <= now) pending.delete(c)
  }

  function startPolling() {
    if (polling) return
    polling = (async () => {
      try {
        for (prune(); pending.size; prune()) {
          try {
            await drain(deps.pollSeconds)
          } catch {
            await new Promise(r => setTimeout(r, 2000))
          }
        }
      } finally {
        polling = null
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

    async send(args: Record<string, string>, deviceId?: string): Promise<ConnectorResult> {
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

    async read(_args: Record<string, string>, deviceId?: string): Promise<ConnectorResult> {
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

    /** Test helper: resolves when the poller has stopped. */
    idle: async () => {
      await polling
    },
  }
}

export const telegram = makeTelegram()
