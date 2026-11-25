// Loads server/.env before any other module reads process.env. It must stay the FIRST import
// of index.ts: ES modules run their imports before their own body, so a module that reads env
// when it is imported (telegram.ts takes its token then) would otherwise see nothing.
try {
  process.loadEnvFile(new URL('../.env', import.meta.url))
} catch {
  // no server/.env yet: everything runs on stubs
}
