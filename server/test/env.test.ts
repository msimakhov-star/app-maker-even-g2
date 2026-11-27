import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadEnv } from '../src/env.ts'

// Guards the load order: telegram.ts reads TELEGRAM_BOT_TOKEN when it is imported, so
// server/.env must be loaded by the FIRST import of index.ts, before any other module runs.
test('index.ts imports env.ts before anything else', () => {
  const src = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
  const firstImport = src.split('\n').find(line => line.startsWith('import '))
  assert.match(firstImport ?? '', /^import '\.\/env\.ts'/)
  assert.ok(!src.includes('loadEnvFile'), 'index.ts must not load the env file itself, after its imports have run')
})

test('loadEnv ignores only a missing .env file', () => {
  const url = new URL('file:///nowhere/.env')
  const fail = (code?: string) => () => { throw Object.assign(new Error('boom'), { code }) }
  assert.doesNotThrow(() => loadEnv(url, fail('ENOENT')))
  assert.throws(() => loadEnv(url, fail('EACCES')), /Could not load server\/\.env: boom/)
  assert.throws(() => loadEnv(url, fail()), /boom/)
})

test('loadEnv fails loudly on a Node without loadEnvFile', () => {
  assert.throws(() => loadEnv(new URL('file:///x/.env'), null), /Node 20\.12/)
})
