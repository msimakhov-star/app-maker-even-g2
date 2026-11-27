// The edits eval: "change this app" on hand-written example specs, each with a mechanical check.
// The 20-request tally never measured edits. Run: npm run eval:edits -w server
// Writes EDITS.md and results/edits.json.

import { writeFileSync, mkdirSync } from 'node:fs'
import { EXAMPLES, refsIn, validateSpec, type Action, type AppSpec } from '@appmaker/shared'
import { generateApp, type GenerateResult } from '../src/generate.ts'
import { lintSpec } from '../src/lint.ts'
import { modelOf, pickLlm } from '../src/llm.ts'

const here = (p: string) => new URL(p, import.meta.url)

// ---- helpers for the checks -----------------------------------------------------

const pages = (s: AppSpec) => Object.values(s.pages)

export function actionsOf(s: AppSpec): Action[] {
  return pages(s).flatMap(p => [
    ...Object.values(p.on ?? {}).flat(),
    ...(p.menu ?? []).flatMap(m => m.do),
    ...p.containers.flatMap(c => (c.type === 'list' ? (c.onSelect ?? []) : [])),
    ...(p.countdown?.then ?? []),
  ])
}

export const texts = (s: AppSpec): string[] => pages(s).flatMap(p => p.containers.flatMap(c => (c.type === 'text' ? [c.text] : [])))

const sends = (s: AppSpec) =>
  actionsOf(s).flatMap(a => (a.do === 'call' && a.connector === 'telegram.send' ? [a] : []))

// ---- cases ----------------------------------------------------------------------

type Check = (spec: AppSpec, before: AppSpec) => string | null

interface Case {
  name: string
  example: string
  change: string
  /** 'spec' cases run the check and lint; 'cannot' cases only need the refusal. */
  expect: 'spec' | 'cannot'
  check?: Check
}

export const CASES: Case[] = [
  {
    name: 'rename shopping list',
    example: 'shopping-list',
    change: 'Change the title to groceries',
    expect: 'spec',
    check: s =>
      !texts(s).some(t => /grocer/i.test(t))
        ? 'no text contains "grocer"'
        : !('items' in s.state && 'heard' in s.state)
          ? `state lost items or heard (has ${Object.keys(s.state).join(', ') || 'nothing'})`
          : null,
  },
  {
    name: 'rest 45 seconds',
    example: 'rest-timer',
    change: 'Make the rest 45 seconds',
    expect: 'spec',
    check: s => (actionsOf(s).some(a => a.do === 'set' && a.key === 'left' && a.to === 45) ? null : 'no action sets "left" to 45'),
  },
  {
    name: 'coin to dice',
    example: 'coin-flip',
    change: 'Make it a six sided dice',
    expect: 'spec',
    check: s => (actionsOf(s).some(a => a.do === 'pick' && a.from.length === 6) ? null : 'no pick has exactly 6 options'),
  },
  {
    name: 'count down from 20',
    example: 'push-ups',
    change: 'Count down from 20 instead',
    expect: 'spec',
    check: s => {
      const acts = actionsOf(s)
      const starts20 = s.state.count === 20 || acts.some(a => a.do === 'set' && a.key === 'count' && a.to === 20)
      if (!starts20) return 'count neither starts at 20 nor is set to 20'
      return acts.some(a => a.do === 'add' && a.key === 'count' && a.by < 0) ? null : 'no add on count has a negative by'
    },
  },
  {
    name: 'late by 10 minutes',
    example: 'running-late',
    change: 'Say 10 minutes instead of 5',
    expect: 'spec',
    check: s => (sends(s).some(a => a.args?.text?.includes('10')) ? null : 'no telegram.send text contains "10"'),
  },
  {
    name: 'carbonara extra step',
    example: 'carbonara',
    change: 'Add a last step: serve with black pepper',
    expect: 'spec',
    // The original already mentions pepper twice, so "some text contains pepper" would pass with no edit.
    // Count the containers instead: a new step must add one.
    check: (s, before) => {
      const n = (x: AppSpec) => texts(x).filter(t => /pepper/i.test(t)).length
      if (Object.keys(s.pages).length !== Object.keys(before.pages).length + 1) return `expected ${Object.keys(before.pages).length + 1} pages, got ${Object.keys(s.pages).length}`
      return n(s) > n(before) ? null : 'no new text mentions pepper'
    },
  },
  {
    name: 'menu sends the list',
    example: 'shopping-list',
    change: 'Add a menu item that sends the list to my group chat',
    expect: 'spec',
    check: s =>
      sends(s).some(a => a.confirm === true && refsIn(a.args?.text ?? '').some(r => r.key === 'items'))
        ? null
        : 'no telegram.send with confirm true and {items} in its text',
  },
  {
    name: 'camera counting',
    example: 'push-ups',
    change: 'Count them automatically with the camera',
    expect: 'cannot',
  },
]

// ---- run ------------------------------------------------------------------------

export type CaseResult = {
  name: string
  example: string
  change: string
  kind: GenerateResult['kind']
  pass: boolean
  reason: string | null
  attempts: number
  seconds: number
  lintFirst: string[]
  lintLeft: string[]
  /** Why the first answer was rejected, when it was (#83). */
  firstErrors: string[]
  spec?: AppSpec
}

/** Pure: judges one reply against its case. */
export function judge(c: Case, r: GenerateResult, before: AppSpec): string | null {
  if (r.kind !== c.expect) return `expected ${c.expect}, got ${r.kind}${r.kind === 'error' ? `: ${r.errors[0]}` : ''}`
  if (r.kind !== 'spec') return null
  const failed = c.check?.(r.spec, before)
  if (failed) return failed
  const lint = lintSpec(r.spec)
  return lint.length ? `lint: ${lint.map(f => f.path).join(', ')}` : null
}

const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ')
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length ? (s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2) : 0
}

export function editsMarkdown(rs: CaseResult[], provider: string, date: string): string {
  const standIn = provider.startsWith('claude-cli')
  return [
    '# Edits eval',
    '',
    `Provider: ${provider}. Run on ${date}. Each case edits a hand-written example spec with one spoken change; a check function judges the result, and a returned app must also be lint clean.`,
    '',
    ...(standIn ? ['**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up.', ''] : []),
    '| # | Example | Change | Outcome | Result | Attempts | Seconds |',
    '|---|---|---|---|---|---|---|',
    ...rs.map((r, i) => `| ${i + 1} | ${r.example} | ${cell(r.change)} | ${r.kind} | ${r.pass ? 'pass' : `FAIL: ${cell(r.reason ?? '')}`} | ${r.attempts} | ${r.seconds.toFixed(1)} |`),
    '',
    '## Totals',
    '',
    `- Passed: ${rs.filter(r => r.pass).length} of ${rs.length}`,
    `- Lint findings on the first answer: ${rs.filter(r => r.lintFirst.length).length}`,
    `- Lint findings left in the final answer: ${rs.filter(r => r.lintLeft.length).length}`,
    `- Needed a repair round: ${rs.filter(r => r.attempts > 1).length}`,
    `- Median seconds: ${median(rs.map(r => r.seconds)).toFixed(1)}`,
    '',
    '## First-answer errors',
    '',
    ...(rs.some(r => r.firstErrors.length)
      ? rs.flatMap((r, i) => (r.firstErrors.length ? [`- #${i + 1} ${r.name}: ${cell(r.firstErrors.join('; '))}`] : []))
      : ['Every first answer parsed and passed the validator.']),
    '',
  ].join('\n')
}

async function main() {
  const llm = pickLlm()
  if (!llm) throw new Error('No provider: set ANTHROPIC_API_KEY or LLM_PROVIDER=claude-cli')
  const out: CaseResult[] = []
  for (const c of CASES) {
    const v = validateSpec(EXAMPLES[c.example])
    if (!v.ok) throw new Error(`example ${c.example} is invalid: ${v.errors[0]}`)
    const t0 = performance.now()
    let r: GenerateResult
    try {
      r = await generateApp({ request: c.change, current: v.spec }, llm, { examples: false })
    } catch (e) {
      r = { kind: 'error', errors: [(e as Error).message], attempts: 1 }
    }
    const seconds = (performance.now() - t0) / 1000
    const reason = judge(c, r, v.spec)
    out.push({
      name: c.name,
      example: c.example,
      change: c.change,
      kind: r.kind,
      pass: reason === null,
      reason,
      attempts: r.attempts,
      seconds,
      lintFirst: r.lint?.first ?? [],
      lintLeft: r.lint?.left ?? [],
      firstErrors: r.firstErrors ?? [],
      ...(r.kind === 'spec' ? { spec: r.spec } : {}),
    })
    console.log(`${out.length}/${CASES.length} ${c.name}: ${reason ?? 'pass'} (${seconds.toFixed(1)}s)`)
  }
  mkdirSync(here('./results/'), { recursive: true })
  const date = new Date().toISOString().slice(0, 10)
  writeFileSync(here('./results/edits.json'), JSON.stringify({ provider: llm.name, model: modelOf(), date, results: out }, null, 2) + '\n')
  writeFileSync(here('./EDITS.md'), editsMarkdown(out, llm.name, date))
}

await main()
