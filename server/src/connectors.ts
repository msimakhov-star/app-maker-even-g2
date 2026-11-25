// Connectors a generated app can call through { do: 'call' }.
// STUB: every connector answers "not connected" until its issue is done.
// Each real connector reads its token from server/.env, never from the request.

import { CONNECTORS, type ConnectorName } from '@appmaker/shared'

export type ConnectorResult = { ok: boolean; text: string }

const connectors: Partial<Record<ConnectorName, (args: Record<string, string>) => Promise<ConnectorResult>>> = {
  // 'notion.append': async ({ text }) => { ... },
  // 'telegram.send': async ({ text }) => { ... },
}

export async function runConnector(name: string, args: Record<string, string>): Promise<ConnectorResult> {
  if (!CONNECTORS.includes(name as ConnectorName)) return { ok: false, text: `Unknown connector ${name}` }
  const run = connectors[name as ConnectorName]
  if (!run) {
    console.log(`[stub] ${name}`, args)
    return { ok: false, text: `${name} not connected yet` }
  }
  return run(args)
}
