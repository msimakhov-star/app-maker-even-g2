// Connectors a generated app can call through { do: 'call' }.
// Each real connector reads its token from server/.env, never from the request.

import { CONNECTORS, type ConnectorName } from '@appmaker/shared'
import { telegram } from './telegram.ts'
import { notion } from './notion.ts'
import { makeReminders } from './reminders.ts'

/** `code` is machine-readable for the glasses, e.g. 'not_paired' to offer Telegram pairing. */
export type ConnectorResult = { ok: boolean; text: string; code?: string }

type Run = (args: Record<string, string>, deviceId: string) => Promise<ConnectorResult>

/** telegram.remind: kept and sent by the server, so it arrives with the app closed (#17). Started by index.ts. */
export const reminders = makeReminders({
  send: (args, device) => telegram.send(args, device),
  paired: device => telegram.status(device).paired,
})

// The bot's /reminders and /cancel commands reach reminders through these two functions, not an import.
telegram.attachReminders({
  list: device => reminders.forDevice(device),
  cancel: (device, id) => reminders.cancel(device, id),
})

// Total on purpose: a connector without a runner must not compile.
const connectors: Record<ConnectorName, Run> = {
  'telegram.send': (args, deviceId) => telegram.send(args, deviceId),
  'telegram.read': (args, deviceId) => telegram.read(args, deviceId),
  'notion.append': args => notion.append(args),
  'telegram.remind': (args, deviceId) => reminders.remind(args, deviceId),
}

export async function runConnector(name: string, args: Record<string, string>, deviceId: string): Promise<ConnectorResult> {
  if (!CONNECTORS.includes(name as ConnectorName)) return { ok: false, text: `Unknown connector ${name}` }
  return connectors[name as ConnectorName](args, deviceId)
}
