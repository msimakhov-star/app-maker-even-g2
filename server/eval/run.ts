// The 20-request tally: runs generateApp on each request, one at a time, and
// writes raw results plus a readable TALLY.md. Run: npm run eval -w server
// The tally decides what goes into Spec v2 (#14).

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import type { AppSpec } from '@appmaker/shared'
import { generateApp, type GenerateResult } from '../src/generate.ts'
import { modelOf, pickLlm } from '../src/llm.ts'

const here = (p: string) => new URL(p, import.meta.url)

export type Row = {
  n: number
  request: string
  kind: GenerateResult['kind']
  attempts: number
  validFirstTime: boolean
  validAfterRepair: boolean
  seconds: number
  missing: string[]
  reason?: string
  question?: string
  errors?: string[]
  /** Kept in latest.json so a person can judge whether the app really does what was asked:
   * a spec can be valid and still be a weaker app than the request. */
  spec?: AppSpec
  closest?: AppSpec
}

export function toRow(n: number, request: string, r: GenerateResult, seconds: number): Row {
  const built = r.kind !== 'error'
  return {
    n,
    request,
    kind: r.kind,
    attempts: r.attempts,
    validFirstTime: built && r.attempts === 1,
    validAfterRepair: built && r.attempts === 2,
    seconds,
    missing: r.kind === 'spec' || r.kind === 'cannot' ? r.missing : [],
    ...(r.kind === 'cannot' ? { reason: r.reason } : {}),
    ...(r.kind === 'question' ? { question: r.question } : {}),
    ...(r.kind === 'error' ? { errors: r.errors } : {}),
    ...(r.kind === 'spec' ? { spec: r.spec } : {}),
    ...(r.kind === 'cannot' && r.closest ? { closest: r.closest } : {}),
  }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return 0
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

export function tagCounts(rows: Row[]): [string, number][] {
  const c = new Map<string, number>()
  for (const t of rows.flatMap(r => r.missing)) c.set(t, (c.get(t) ?? 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ')

export function tallyMarkdown(rows: Row[], provider: string, date: string): string {
  const count = (f: (r: Row) => boolean) => rows.filter(f).length
  const standIn = provider.startsWith('claude-cli')
  const lines = [
    '# 20-request tally',
    '',
    `Provider: ${provider}. Run on ${date}.`,
    '',
    ...(standIn
      ? ['**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.', '']
      : []),
    'Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.',
    '',
    '| # | Request | Outcome | Valid 1st | Valid after repair | Seconds | Missing | Reason / errors |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map(
      r =>
        `| ${r.n} | ${cell(r.request)} | ${r.kind} | ${r.validFirstTime ? 'yes' : 'no'} | ${r.validAfterRepair ? 'yes' : 'no'} | ${r.seconds.toFixed(1)} | ${r.missing.join(', ') || '-'} | ${cell(r.reason ?? r.question ?? r.errors?.join('; ') ?? '')} |`,
    ),
    '',
    '## Totals',
    '',
    `- Valid first time: ${count(r => r.validFirstTime)} of ${rows.length}`,
    `- Valid after repair: ${count(r => r.validAfterRepair)}`,
    `- Failed (invalid after repair): ${count(r => r.kind === 'error')}`,
    `- Refused (cannot): ${count(r => r.kind === 'cannot')}`,
    `- Questions: ${count(r => r.kind === 'question')}`,
    `- Median seconds: ${median(rows.map(r => r.seconds)).toFixed(1)}`,
    '',
    '## Missing tags, most frequent first',
    '',
    ...tagCounts(rows).map(([t, n]) => `- ${t}: ${n}`),
    '',
  ]
  return lines.join('\n')
}

async function main() {
  const llm = pickLlm()
  if (!llm) throw new Error('No provider: set ANTHROPIC_API_KEY or LLM_PROVIDER=claude-cli')
  const requests = JSON.parse(readFileSync(here('./requests.json'), 'utf8')) as string[]
  const rows: Row[] = []
  for (const [i, request] of requests.entries()) {
    const t0 = performance.now()
    let result: GenerateResult
    try {
      result = await generateApp({ request }, llm)
    } catch (e) {
      result = { kind: 'error', errors: [(e as Error).message], attempts: 1 }
    }
    const row = toRow(i + 1, request, result, (performance.now() - t0) / 1000)
    rows.push(row)
    console.log(`${row.n}/${requests.length} ${row.kind} ${row.seconds.toFixed(1)}s ${request}`)
  }
  mkdirSync(here('./results/'), { recursive: true })
  const date = new Date().toISOString().slice(0, 10)
  writeFileSync(here('./results/latest.json'), JSON.stringify({ provider: llm.name, model: modelOf(), date, rows }, null, 2) + '\n')
  writeFileSync(here('./TALLY.md'), tallyMarkdown(rows, llm.name, date))
}

await main()
