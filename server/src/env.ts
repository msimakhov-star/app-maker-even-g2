// Loads server/.env before any other module reads process.env. It must stay the FIRST import
// of index.ts: ES modules run their imports before their own body, so a module that reads env
// when it is imported (telegram.ts takes its token then) would otherwise see nothing.

type LoadEnvFile = (path: URL) => void

// Only a missing file is fine (everything then runs on stubs). Any other failure, such as a
// Node older than 20.12 without loadEnvFile or an unreadable .env, must stop the server:
// swallowing it would quietly run on stubs with real keys sitting unused.
export function loadEnv(path: URL, load: LoadEnvFile | null = process.loadEnvFile ?? null): void {
  if (!load) throw new Error('Node 20.12 or newer is required: process.loadEnvFile is missing')
  try {
    load(path)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
    throw new Error(`Could not load server/.env: ${(err as Error).message}`, { cause: err })
  }
}

loadEnv(new URL('../.env', import.meta.url))
