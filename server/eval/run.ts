// The 20-request tally: runs generateApp on each request (--runs N times each, one at a
// time) and writes raw results plus a readable TALLY.md. Run: npm run eval -w server
// It measures the model, so the instant example answers are switched off.
// The tally decided what went into Spec v2 (#14); with --runs it also shows which requests are unstable.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import type { AppSpec } from '@appmaker/shared'
import { generateApp, type GenerateResult } from '../src/generate.ts'
import { modelOf, pickLlm } from '../src/llm.ts'

const here = (p: string) => new URL(p, import.meta.url)

export type Row = {
  n: number
  run: number
  request: string
  kind: GenerateResult['kind']
  attempts: number
  /** The first answer was a valid reply (it may still have been sent back because of lint). */
  validFirstTime: boolean
  validAfterRepair: boolean
  seconds: number
  missing: string[]
  /** What lint found on the first valid answer, and what it still found on the final one. */
  lintFirst: string[]
  lintLeft: string[]
  /** Why the first answer was rejected (parse or validator errors). Empty when it was valid.
   * Without it a first-time miss had no known cause (#83). */
  firstErrors: string[]
  reason?: string
  question?: string
  errors?: string[]
  /** Kept in latest.json so a person can judge whether the app really does what was asked:
   * a spec can be valid and still be a weaker app than the request. */
  spec?: AppSpec
  closest?: AppSpec
}

export function toRow(n: number, run: number, request: string, r: GenerateResult, seconds: number): Row {
  const built = r.kind !== 'error'
  const lintFirst = r.lint?.first ?? []
  const first = built && (r.attempts === 1 || lintFirst.length > 0)
  return {
    n,
    run,
    request,
    kind: r.kind,
    attempts: r.attempts,
    validFirstTime: first,
    validAfterRepair: built && !first,
    seconds,
    missing: r.kind === 'spec' || r.kind === 'cannot' ? r.missing : [],
    lintFirst,
    lintLeft: r.lint?.left ?? [],
    firstErrors: r.firstErrors ?? [],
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

function counts(items: string[]): [string, number][] {
  const c = new Map<string, number>()
  for (const t of items) c.set(t, (c.get(t) ?? 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

export const tagCounts = (rows: Row[]) => counts(rows.flatMap(r => r.missing))

const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ')

/** Rows grouped by request, in request order. */
function byRequest(rows: Row[]): Row[][] {
  const groups = new Map<number, Row[]>()
  for (const r of rows) groups.set(r.n, [...(groups.get(r.n) ?? []), r])
  return [...groups.values()]
}

/** The menu gesture is invisible, so every page with a menu should say "Menu: tap, then hold". */
export function menuHint(rows: Row[]): string {
  const apps = rows.flatMap(r => [r.spec, r.closest]).filter((s): s is AppSpec => s !== undefined)
  const withMenu = apps.filter(s => Object.values(s.pages).some(p => p.menu?.length))
  const told = withMenu.filter(s =>
    Object.values(s.pages).every(p => !p.menu?.length || p.containers.some(c => c.type === 'text' && /menu[^\n]*\bhold\b/i.test(c.text))),
  )
  return `${told.length} of ${withMenu.length}`
}

export function tallyMarkdown(rows: Row[], provider: string, date: string, runs: number): string {
  const count = (f: (r: Row) => boolean) => rows.filter(f).length
  const groups = byRequest(rows)
  const standIn = provider.startsWith('claude-cli')
  const of = `of ${rows.length} runs`
  const unstable = groups.filter(g => new Set(g.map(r => r.kind)).size > 1)
  const lintMessages = counts([...rows.flatMap(r => r.lintFirst), ...rows.flatMap(r => r.lintLeft)].map(m => m.replace(/^[^:]*: /, '')))
  const lines = [
    `# ${groups.length}-request tally`,
    '',
    `Provider: ${provider}. Run on ${date}. ${runs} run${runs === 1 ? '' : 's'} per request, example requests not shortcut (the model is measured).`,
    '',
    ...(standIn
      ? ['**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.', '']
      : []),
    'Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.',
    'Lint 1st = runs whose first valid answer had on-screen lies (see src/lint.ts); Lint left = runs that still had them in the final answer.',
    '',
    '| # | Request | Outcomes | Valid 1st | Lint 1st | Lint left | Median s |',
    '|---|---|---|---|---|---|---|',
    ...groups.map(g => {
      const n = g.length
      const x = (f: (r: Row) => boolean) => `${g.filter(f).length}/${n}`
      return `| ${g[0]!.n} | ${cell(g[0]!.request)} | ${g.map(r => r.kind).join(', ')} | ${x(r => r.validFirstTime)} | ${x(r => r.lintFirst.length > 0)} | ${x(r => r.lintLeft.length > 0)} | ${median(g.map(r => r.seconds)).toFixed(1)} |`
    }),
    '',
    '## Totals',
    '',
    `- Valid first time: ${count(r => r.validFirstTime)} ${of}`,
    `- Valid only after repair: ${count(r => r.validAfterRepair)}`,
    `- Failed (invalid after repair): ${count(r => r.kind === 'error')}`,
    `- Refused (cannot): ${count(r => r.kind === 'cannot')}`,
    `- Questions: ${count(r => r.kind === 'question')}`,
    `- Lint findings on the first valid answer: ${count(r => r.lintFirst.length > 0)} ${of}`,
    `- Repaired clean after lint (first had findings, final has none): ${count(r => r.lintFirst.length > 0 && r.lintLeft.length === 0)}`,
    `- Findings left in the final answer: ${count(r => r.lintLeft.length > 0)}`,
    `- Median seconds: ${median(rows.map(r => r.seconds)).toFixed(1)}`,
    `- Apps whose menu pages say how to open the menu: ${menuHint(rows)}`,
    '',
    '## Stability',
    '',
    ...(runs < 2 ? ['Needs --runs 2 or more.'] : unstable.length ? unstable.map(g => `- #${g[0]!.n} ${cell(g[0]!.request)}: ${g.map(r => r.kind).join(', ')}`) : ['Every request had the same outcome in every run.']),
    '',
    '## Lint',
    '',
    ...(lintMessages.length ? lintMessages.map(([m, n]) => `- ${n}x ${cell(m)}`) : ['No findings.']),
    '',
    '## First-answer errors',
    '',
    'Why a first answer was sent back (lint findings are listed above). Each one cost a repair round.',
    '',
    ...(rows.some(r => r.firstErrors.length)
      ? rows.filter(r => r.firstErrors.length).map(r => `- #${r.n} run ${r.run}: ${cell(r.firstErrors.join('; '))}`)
      : ['Every first answer parsed and passed the validator.']),
    '',
    '## Reasons for refusals and errors',
    '',
    ...rows.filter(r => r.reason || r.errors).map(r => `- #${r.n} run ${r.run}: ${cell(r.reason ?? r.errors!.join('; '))}`),
    '',
    '## Missing tags, most frequent first',
    '',
    ...tagCounts(rows).map(([t, n]) => `- ${t}: ${n}`),
    '',
  ]
  return lines.join('\n')
}

function runsArg(argv: string[]): number {
  const i = argv.indexOf('--runs')
  const n = i < 0 ? 1 : Number(argv[i + 1])
  if (!Number.isInteger(n) || n < 1) throw new Error('--runs needs a whole number of at least 1')
  return n
}

async function main() {
  const llm = pickLlm()
  if (!llm) throw new Error('No provider: set ANTHROPIC_API_KEY or LLM_PROVIDER=claude-cli')
  const runs = runsArg(process.argv.slice(2))
  const requests = JSON.parse(readFileSync(here('./requests.json'), 'utf8')) as string[]
  const rows: Row[] = []
  for (const [i, request] of requests.entries()) {
    for (let run = 1; run <= runs; run++) {
      const t0 = performance.now()
      let result: GenerateResult
      try {
        result = await generateApp({ request }, llm, { examples: false })
      } catch (e) {
        result = { kind: 'error', errors: [(e as Error).message], attempts: 1 }
      }
      const row = toRow(i + 1, run, request, result, (performance.now() - t0) / 1000)
      rows.push(row)
      console.log(`${row.n}/${requests.length} run ${run} ${row.kind} ${row.seconds.toFixed(1)}s lint ${row.lintFirst.length}>${row.lintLeft.length} ${request}`)
    }
  }
  mkdirSync(here('./results/'), { recursive: true })
  const date = new Date().toISOString().slice(0, 10)
  writeFileSync(here('./results/latest.json'), JSON.stringify({ provider: llm.name, model: modelOf(), date, runs, rows }, null, 2) + '\n')
  writeFileSync(here('./TALLY.md'), tallyMarkdown(rows, llm.name, date, runs))
}

await main()
