// Backend for the app maker. The glasses app talks only to this server, so
// app.json needs one whitelist entry and no key ever ships to the phone.
//
// Locked (issue #15, see lock.ts): every route except /health and /device needs
// `Authorization: Device <id>.<secret>`, or it answers 401 { error, code: 'device' }.
// Over a daily cap: 429 { error, code: 'cap' }. CORS allows ALLOWED_ORIGINS and a page from the same
// host. A Host that is not localhost, an IP address, a .local name or in ALLOWED_HOSTS gets
// 403 { code: 'host' } (DNS rebinding).
//
// Endpoints (the runtime depends on these shapes, see runtime/src/api.ts):
//   GET  /health                                   -> { ok: true }
//   POST /device   (no body)                       -> { id, secret }   (anonymous, once per install)
//   POST /generate { request, current?, answer? }  -> 200 { spec }
//                                                     | 200 { question, options }  (one clarifying question, 2 or 3 options)
//                                                     | 200 { cannot, closest? }   (cannot = one-line reason, closest = a spec)
//                                                     | 422 { errors }
//        current = edit this app. answer = the user's pick for an earlier question.
//   POST /ask      { prompt }                      -> { text }
//   POST /call     { connector, args }             -> { ok, text }
//   POST /telegram/pair (no body)                  -> { code, botUsername } | 503 { error }
//   GET  /telegram/status                          -> { paired }
//        Telegram is always tied to the authenticated device, never to an id in the request,
//        so one device can never read or post to another device's chat.
//   POST /stt      raw PCM s16le 16 kHz mono body  -> { text }

import './env.ts' // first: loads server/.env before any module below reads it
import { fileURLToPath } from 'node:url'
import { Lock, lockConfig } from './lock.ts'
import { createApp } from './app.ts'
import { routes } from './routes.ts'
import { reminders } from './connectors.ts'
import { telegram } from './telegram.ts'

const PORT = Number(process.env.PORT ?? 8787)
// Registered devices live in server/data/ (gitignored), so a restart keeps everyone logged in.
const lock = new Lock(lockConfig(process.env, fileURLToPath(new URL('../data/devices.json', import.meta.url))))

// Last line of defence: log and keep serving, because one stray rejection must not end the demo.
process.on('unhandledRejection', reason => console.error('unhandled rejection', reason))

createApp({ lock, routes }).listen(PORT, () =>
  console.log(`app maker server on http://localhost:${PORT}, allowed origins: ${lock.config.origins.join(', ')}`),
)
// Reminders saved before a restart are scheduled again (#17).
reminders.start()
// Answer /help, /reminders, /cancel and /unpair while a chat is paired (#84).
telegram.start()
