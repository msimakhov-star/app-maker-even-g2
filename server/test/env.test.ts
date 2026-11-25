import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Guards the load order: telegram.ts reads TELEGRAM_BOT_TOKEN when it is imported, so
// server/.env must be loaded by the FIRST import of index.ts, before any other module runs.
test('index.ts imports env.ts before anything else', () => {
  const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
  const firstImport = src.split('\n').find(line => line.startsWith('import '))
  assert.match(firstImport ?? '', /^import '\.\/env\.ts'/)
  assert.ok(!src.includes('loadEnvFile'), 'index.ts must not load the env file itself, after its imports have run')
})
