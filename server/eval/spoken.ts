// The spoken eval: say the request with a macOS voice, turn the audio into text with the local
// whisper server, build the app from the transcript, and check the app. One request at a time.
// It measures what exists: generateApp is called with its defaults and nothing is changed for the test.
// Run: npm run eval:spoken -w server
// Options: --label <name> (default small), --stt-url <url>, --only 3,7 (refused on a full run unless --force),
// --report (rebuild SPOKEN.md from every results/spoken-*.json, runs nothing).

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { validateSpec, type Action, type AppSpec, type Page } from '@appmaker/shared'
import { generateApp, type GenerateResult } from '../src/generate.ts'
import { lintSpec } from '../src/lint.ts'
import { modelOf, pickLlm } from '../src/llm.ts'
import { pickStt, transcribePcm } from '../src/stt.ts'

const here = (p: string) => new URL(p, import.meta.url)

const VOICES = ['Daniel', 'Samantha', 'Karen', 'Moira', 'Rishi']
const DEFAULT_STT_URL = 'http://127.0.0.1:8791/v1'
const RUN_ORDER = ['small', 'large', 'large-v2']
const SLOW_SECONDS = 12
const WER_LIMIT = 0.25

export type Request = {
  id: number
  area: string
  say: string
  voice: string
  rate: number
  noise: boolean
  expect: { kind: string[]; check?: string }
}

export type Cause = 'stt_error' | 'mishearing' | 'generation_error' | 'wrong_kind' | 'wrong_app'

// ---- checks over an AppSpec (pure) ------------------------------------------------

const pages = (spec: AppSpec): Page[] => Object.values(spec.pages)

function pageActions(page: Page): Action[] {
  return [
    ...Object.values(page.on ?? {}).flat(),
    ...(page.menu ?? []).flatMap(m => m.do),
    ...page.containers.flatMap(c => (c.type === 'list' ? (c.onSelect ?? []) : [])),
    ...(page.countdown?.then ?? []),
  ]
}
const allActions = (spec: AppSpec): Action[] => pages(spec).flatMap(pageActions)

export const counter = (spec: AppSpec): boolean =>
  pages(spec).some(p => Object.values(p.on ?? {}).some(list => list.some(a => a.do === 'add')))

export const countdown = (spec: AppSpec): boolean => pages(spec).some(p => p.countdown !== undefined)

export const tickList = (spec: AppSpec): boolean =>
  pages(spec).some(p =>
    p.containers.some(c => c.type === 'list' && c.itemsFrom !== undefined && c.ticks === true && (c.onSelect ?? []).some(a => a.do === 'tick')),
  )

export const tickListByVoice = (spec: AppSpec): boolean => tickList(spec) && allActions(spec).some(a => a.do === 'listen')

export const steps = (spec: AppSpec): boolean => pages(spec).length >= 4

export const stepsOrTicks = (spec: AppSpec): boolean => pages(spec).length >= 3 || tickList(spec)

export const pick = (spec: AppSpec): boolean => allActions(spec).some(a => a.do === 'pick')

const callWith = (spec: AppSpec, connector: string, confirm?: boolean): boolean =>
  allActions(spec).some(a => a.do === 'call' && a.connector === connector && (confirm === undefined || a.confirm === confirm))

export const notionConfirm = (spec: AppSpec): boolean => callWith(spec, 'notion.append', true)
export const telegramConfirm = (spec: AppSpec): boolean => callWith(spec, 'telegram.send', true)
export const telegramRead = (spec: AppSpec): boolean => callWith(spec, 'telegram.read')

/** Case-insensitive: some text container's text, or a string state value, contains the fragment. */
export function hasText(spec: AppSpec, fragment: string): boolean {
  const f = fragment.toLowerCase()
  const texts = pages(spec).flatMap(p => p.containers.flatMap(c => (c.type === 'text' ? [c.text] : [])))
  const strings = Object.values(spec.state).filter((v): v is string => typeof v === 'string')
  return [...texts, ...strings].some(t => t.toLowerCase().includes(f))
}

const SPEC_CHECKS: Record<string, (spec: AppSpec) => boolean> = {
  counter,
  countdown,
  tick_list: tickList,
  tick_list_by_voice: tickListByVoice,
  steps,
  steps_or_ticks: stepsOrTicks,
  pick,
  notion_confirm: notionConfirm,
  telegram_confirm: telegramConfirm,
  telegram_read: telegramRead,
}

export const CHECK_NAMES = [...Object.keys(SPEC_CHECKS), 'text:<fragment>', 'countdown_or_closest']

/** What the generator replied, reduced to what the checks need. */
export type Outcome = { kind: string; spec?: AppSpec; closest?: AppSpec }

/** An unknown name throws: that is a mistake in the request file, not a failed request. */
export function runCheck(check: string, o: Outcome): boolean {
  if (check === 'countdown_or_closest') {
    if (o.kind === 'spec') return o.spec !== undefined && countdown(o.spec)
    if (o.kind === 'cannot') return o.closest !== undefined && countdown(o.closest)
    return false
  }
  if (check.startsWith('text:')) return o.kind === 'spec' && o.spec !== undefined && hasText(o.spec, check.slice(5))
  const fn = SPEC_CHECKS[check]
  if (!fn) throw new Error(`Unknown check "${check}". Known: ${CHECK_NAMES.join(', ')}`)
  return o.kind === 'spec' && o.spec !== undefined && fn(o.spec)
}

// ---- word error rate (pure) -------------------------------------------------------

export const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)

export const normalise = (s: string): string => words(s).join(' ')

/** Word edit distance divided by the number of spoken words. */
export function wer(spoken: string, heard: string): number {
  const a = words(spoken)
  const b = words(heard)
  if (!a.length) return b.length ? 1 : 0
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]! / a.length
}

/** First matching cause in the brief's order of precedence; undefined when the request passed. */
export function causeOf(f: { pass: boolean; sttOk: boolean; wer: number; kind: string; kindOk: boolean }): Cause | undefined {
  if (f.pass) return undefined
  if (!f.sttOk) return 'stt_error'
  if (f.wer > WER_LIMIT) return 'mishearing'
  if (f.kind === 'error') return 'generation_error'
  if (!f.kindOk) return 'wrong_kind'
  return 'wrong_app'
}

// ---- audio ------------------------------------------------------------------------

// say was seen to hang once with no output, so every tool call has a deadline and say gets one retry.
const TOOL_TIMEOUT_MS = 45_000

async function run(cmd: string, args: string[]): Promise<string> {
  try {
    return await runOnce(cmd, args)
  } catch (e) {
    if (cmd !== 'say') throw e
    return runOnce(cmd, args)
  }
}

function runOnce(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: TOOL_TIMEOUT_MS })
    let out = ''
    let err = ''
    child.stdout.on('data', d => (out += d))
    child.stderr.on('data', d => (err += d))
    child.on('error', reject)
    child.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code ?? 'after timeout'}: ${err.slice(0, 300)}`))))
  })
}

async function checkVoices() {
  const listed = await run('say', ['-v', '?'])
  const have = new Set(listed.split('\n').map(l => l.split(/\s+\S+\s+#|\s{2,}/)[0]!.replace(/\s*\(.*$/, '').trim()))
  const missing = VOICES.filter(v => !have.has(v))
  if (missing.length) throw new Error(`Missing macOS voices: ${missing.join(', ')}. Install them in System Settings, Accessibility, Spoken Content.`)
}

async function makePcm(dir: string, r: Request): Promise<Buffer> {
  const wav = join(dir, `${r.id}.wav`)
  const pcm = join(dir, `${r.id}.pcm`)
  await run('say', ['-v', r.voice, '-r', String(r.rate), '-o', wav, '--data-format=LEI16@16000', r.say])
  if (r.noise) {
    await run('ffmpeg', [
      '-loglevel', 'error', '-y', '-i', wav,
      '-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=0.02:sample_rate=16000:seed=${r.id}`,
      '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=first:normalize=0',
      '-f', 's16le', '-ac', '1', '-ar', '16000', pcm,
    ])
  } else {
    await run('ffmpeg', ['-loglevel', 'error', '-y', '-i', wav, '-f', 's16le', '-ac', '1', '-ar', '16000', pcm])
  }
  return readFileSync(pcm)
}

// ---- one request ------------------------------------------------------------------

export type Row = {
  id: number
  area: string
  say: string
  voice: string
  rate: number
  noise: boolean
  expectKind: string[]
  expectCheck?: string
  transcript: string
  wer: number
  sttSeconds: number
  genSeconds: number
  kind: string
  attempts: number
  pass: boolean
  cause?: Cause
  checkResult: boolean | null
  lintLeft: string[]
  slow: boolean
  reason?: string
  question?: string
  options?: string[]
  errors: string[]
  spec?: AppSpec
  closest?: AppSpec
}

const secondsSince = (t0: number) => (performance.now() - t0) / 1000

async function runOne(dir: string, r: Request, llm: NonNullable<ReturnType<typeof pickLlm>>, sttUrl: string): Promise<Row> {
  const errors: string[] = []
  const row: Row = {
    id: r.id, area: r.area, say: r.say, voice: r.voice, rate: r.rate, noise: r.noise,
    expectKind: r.expect.kind, ...(r.expect.check ? { expectCheck: r.expect.check } : {}),
    transcript: '', wer: 1, sttSeconds: 0, genSeconds: 0, kind: 'none', attempts: 0,
    pass: false, checkResult: null, lintLeft: [], slow: false, errors,
  }

  // Audio and speech to text. A failure of the audio tools themselves counts as an stt error.
  let sttOk = false
  let t0 = performance.now()
  try {
    const pcm = await makePcm(dir, r)
    t0 = performance.now()
    const s = await transcribePcm(pcm, pickStt({ STT_API_KEY: 'local', STT_BASE_URL: sttUrl }))
    row.sttSeconds = secondsSince(t0)
    if (s.ok) {
      sttOk = true
      row.transcript = s.text
      row.wer = wer(r.say, s.text)
    } else errors.push(`stt ${s.status}: ${s.error}`)
  } catch (e) {
    row.sttSeconds = secondsSince(t0)
    errors.push(`stt: ${(e as Error).message}`)
  }

  // Generation, only when there is a transcript to work from.
  let result: GenerateResult | undefined
  if (sttOk) {
    t0 = performance.now()
    try {
      result = await generateApp({ request: row.transcript }, llm)
    } catch (e) {
      result = { kind: 'error', errors: [(e as Error).message], attempts: 1 }
    }
    row.genSeconds = secondsSince(t0)
    row.kind = result.kind
    row.attempts = result.attempts
    if (result.kind === 'error') errors.push(...result.errors)
    if (result.kind === 'spec') row.spec = result.spec
    if (result.kind === 'cannot') {
      row.reason = result.reason
      if (result.closest) row.closest = result.closest
    }
    if (result.kind === 'question') {
      row.question = result.question
      row.options = result.options
    }
  }

  // Validate and lint again, here, on what came back.
  const lintOf = (spec: AppSpec, what: string) => {
    const v = validateSpec(spec)
    if (!v.ok) {
      errors.push(...v.errors.map(m => `${what} invalid: ${m}`))
      return false
    }
    row.lintLeft.push(...lintSpec(spec).map(f => `${what} ${f.path}: ${f.message}`))
    return true
  }
  let specValid = true
  if (row.spec) specValid = lintOf(row.spec, 'spec')
  if (row.closest) lintOf(row.closest, 'closest')

  // The check. It runs on a spec, or on the closest of a cannot (countdown_or_closest).
  const kindOk = r.expect.kind.includes(row.kind)
  if (r.expect.check && result && kindOk && (row.kind === 'spec' || r.expect.check === 'countdown_or_closest')) {
    row.checkResult = runCheck(r.expect.check, { kind: row.kind, spec: row.spec, closest: row.closest })
  } else if (r.expect.check && result && !kindOk) row.checkResult = null
  row.pass = sttOk && kindOk && specValid && row.checkResult !== false
  row.cause = causeOf({ pass: row.pass, sttOk, wer: row.wer, kind: row.kind, kindOk: kindOk && specValid })
  row.slow = row.sttSeconds + row.genSeconds > SLOW_SECONDS
  return row
}


// ---- report -----------------------------------------------------------------------

export type RunFile = {
  label: string
  sttUrl: string
  commit: string
  provider: string
  model: string
  date: string
  rows: Row[]
}

/** Fixed order first, then any other label alphabetically. */
export function orderLabels(labels: string[]): string[] {
  const known = RUN_ORDER.filter(l => labels.includes(l))
  return [...known, ...labels.filter(l => !RUN_ORDER.includes(l)).sort()]
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return 0
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}
const worst = (xs: number[]) => (xs.length ? Math.max(...xs) : 0)
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ')
const expectedKind = (r: Row) => r.expectKind[0] ?? 'spec'
const CAUSES: Cause[] = ['stt_error', 'mishearing', 'generation_error', 'wrong_kind', 'wrong_app']

/** One line saying what happened to a failed request. */
function failureLine(r: Row): string {
  const head = `#${r.id}`
  switch (r.cause) {
    case 'stt_error':
      return `${head}: ${cell(r.errors.join('; '))}`
    case 'mishearing':
      return `${head}: WER ${r.wer.toFixed(2)}. said "${cell(r.say)}", heard "${cell(r.transcript)}"`
    case 'generation_error':
      return `${head}: ${cell(r.errors.join('; ') || 'generateApp failed')}`
    case 'wrong_kind': {
      const extra = r.reason ? `reason: ${r.reason}` : r.question ? `question: ${r.question}${r.options?.length ? ` (${r.options.join(' / ')})` : ''}` : r.spec ? `app: ${r.spec.name}` : ''
      return `${head}: expected ${r.expectKind.join(' or ')}, got ${r.kind}${extra ? `. ${cell(extra)}` : ''}`
    }
    case 'wrong_app': {
      const app = r.spec?.name ?? r.closest?.name ?? 'no app'
      const why = r.errors.length ? `; ${cell(r.errors.join('; '))}` : ''
      return `${head}: check ${r.expectCheck ?? '(none)'} failed on "${cell(app)}"${why}`
    }
    default:
      return head
  }
}

const same = (r: Row) => normalise(r.say) === normalise(r.transcript)
const resultOf = (r: Row) => (r.pass ? 'pass' : `FAIL ${r.cause}`)
const ids = (xs: Row[]) => xs.map(r => `#${r.id}`).join(', ') || 'none'

function runSection(run: RunFile): string[] {
  const rows = run.rows
  const slow = rows.filter(r => r.slow)
  const lint = rows.filter(r => r.lintLeft.length > 0)
  const causes = new Map<Cause, Row[]>()
  for (const r of rows.filter(r => !r.pass)) causes.set(r.cause!, [...(causes.get(r.cause!) ?? []), r])
  const ranked = [...causes].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  return [
    `### Run: ${run.label}`,
    '',
    '#### Failures by cause',
    '',
    ...(ranked.length
      ? ranked.flatMap(([c, rs]) => [`${c} (${rs.length}): ${ids(rs)}`, '', ...rs.map(r => `- ${failureLine(r)}`), ''])
      : ['No failures.', '']),
    '#### Slow',
    '',
    ids(slow),
    '',
    '#### Lint left',
    '',
    ...(lint.length ? lint.flatMap(r => [`- #${r.id}`, ...r.lintLeft.map(m => `  - ${cell(m)}`)]) : ['none']),
    '',
  ]
}

export function reportMarkdown(runsIn: RunFile[]): string {
  const order = orderLabels(runsIn.map(r => r.label))
  const runs = order.map(l => runsIn.find(r => r.label === l)!)
  if (!runs.length) return '# Spoken eval\n\nNo runs found.\n'
  const n = runs[0]!.rows.length
  const rowOf = (run: RunFile, id: number) => run.rows.find(r => r.id === id)
  const allIds = [...new Set(runs.flatMap(r => r.rows.map(x => x.id)))].sort((a, b) => a - b)
  const head = '| ' + ['', ...runs.map(r => r.label)].join(' | ') + ' |'
  const sep = '|' + ['', ...runs].map(() => '---').join('|') + '|'
  const stat = (name: string, f: (run: RunFile) => string) => `| ${name} | ${runs.map(f).join(' | ')} |`
  const genOf = (run: RunFile) => run.rows.filter(r => r.kind !== 'none').map(r => r.genSeconds)

  const lines = [
    `# Spoken eval (${n} requests)`,
    '',
    'Each request is spoken with a macOS voice, transcribed by a local whisper server, built into an app from the transcript, then validated, linted and checked. Seconds through the Claude Code CLI include CLI start-up, so they are slower than the API will be.',
    '',
    'App generation is a language model and is not deterministic, so a changed outcome between runs can come from the model as well as from the speech step. The transcript columns are the direct evidence for the speech step.',
    '',
    ...(runs.some(r => r.label === 'small')
      ? ['The run labelled small was made before the noise seed existed, so the noise in its ten noisy requests was different noise at the same level. Later runs use a fixed seed per request and hear the same audio every time.', '']
      : []),
    '## Runs',
    '',
    '| run | speech to text | LLM provider | model | date | commit |',
    '|---|---|---|---|---|---|',
    ...runs.map(r => `| ${r.label} | ${r.sttUrl} | ${r.provider} | ${r.model} | ${r.date} | ${r.commit} |`),
    '',
    '## Totals',
    '',
    head,
    sep,
    stat(`Passed of ${n}`, r => String(r.rows.filter(x => x.pass).length)),
    ...['spec', 'cannot', 'question'].map(k =>
      stat(`Passed, expected ${k}`, r => {
        const of = r.rows.filter(x => expectedKind(x) === k)
        return `${of.filter(x => x.pass).length} of ${of.length}`
      }),
    ),
    stat('Transcripts that differ from the words spoken', r => String(r.rows.filter(x => !same(x)).length)),
    stat('Mean word error rate', r => mean(r.rows.map(x => x.wer)).toFixed(3)),
    stat('Speech to text median s', r => median(r.rows.map(x => x.sttSeconds)).toFixed(1)),
    stat('Speech to text worst s', r => worst(r.rows.map(x => x.sttSeconds)).toFixed(1)),
    stat('Generation median s', r => median(genOf(r)).toFixed(1)),
    stat('Generation worst s', r => worst(genOf(r)).toFixed(1)),
    stat(`Slow (over ${SLOW_SECONDS} s)`, r => String(r.rows.filter(x => x.slow).length)),
    stat('Lint left', r => String(r.rows.filter(x => x.lintLeft.length > 0).length)),
    ...CAUSES.map(c => stat(`Failed: ${c}`, r => String(r.rows.filter(x => x.cause === c).length))),
    '',
    'Expected kind is the first kind listed for the request.',
    '',
    '## Requests',
    '',
    '| id | voice | spoken | ' + runs.map(r => `${r.label} transcript | ${r.label} result`).join(' | ') + ' |',
    '|---|---|---|' + runs.map(() => '---|---').join('|'),
    ...allIds.map(id => {
      const first = rowOf(runs[0]!, id) ?? runs.map(r => rowOf(r, id)).find(Boolean)!
      const cols = runs.map(run => {
        const r = rowOf(run, id)
        if (!r) return 'not run | not run'
        return `${same(r) ? 'same' : cell(r.transcript || '(none)')} | ${r.kind} ${resultOf(r)}`
      })
      return `| ${id} | ${first.voice} ${first.rate}${first.noise ? ' noise' : ''} | ${cell(first.say)} | ${cols.join(' | ')} |`
    }),
    '',
    '## Transcripts that differ between runs',
    '',
  ]
  const differ = allIds.filter(id => new Set(runs.map(run => normalise(rowOf(run, id)?.transcript ?? ''))).size > 1)
  lines.push(
    ...(runs.length < 2 ? ['Needs two runs.'] : differ.length ? differ.flatMap(id => [`- #${id}`, ...runs.map(run => `  - ${run.label}: ${cell(rowOf(run, id)?.transcript ?? 'not run')}`)]) : ['All runs heard the same words.']),
    '',
    '## Changed outcome between runs',
    '',
  )
  const changed = allIds.filter(id => {
    const rs = runs.map(run => rowOf(run, id)).filter((r): r is Row => r !== undefined)
    return rs.some(r => r.pass) && rs.some(r => !r.pass)
  })
  lines.push(
    ...(runs.length < 2 ? ['Needs two runs.'] : changed.length ? changed.map(id => `- #${id}: ` + runs.map(run => { const r = rowOf(run, id); return r ? `${run.label} ${r.kind} ${resultOf(r)}` : `${run.label} not run` }).join(', ')) : ['No request passed in one run and failed in another.']),
    '',
    '## Per run',
    '',
    ...runs.flatMap(runSection),
  )
  return lines.join('\n')
}

// ---- main -------------------------------------------------------------------------

function flag(argv: string[], name: string, fallback: string): string {
  const i = argv.indexOf(name)
  if (i < 0) return fallback
  const v = argv[i + 1]
  if (!v || v.startsWith('--')) throw new Error(`${name} needs a value`)
  return v
}

function onlyArg(argv: string[]): Set<number> | null {
  if (!argv.includes('--only')) return null
  const ids = flag(argv, '--only', '').split(',').map(Number)
  if (ids.some(x => !Number.isInteger(x))) throw new Error('--only needs ids like 3,7')
  return new Set(ids)
}

function loadRuns(): RunFile[] {
  const dir = here('./results/')
  mkdirSync(dir, { recursive: true })
  return readdirSync(dir)
    .filter(f => /^spoken-.+\.json$/.test(f))
    .map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as RunFile)
}

const writeReport = () => writeFileSync(here('./SPOKEN.md'), reportMarkdown(loadRuns()))

async function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--report')) return writeReport()

  const label = flag(argv, '--label', 'small')
  if (!/^[\w.-]+$/.test(label)) throw new Error('--label may only use letters, digits, dot, dash and underscore')
  const sttUrl = flag(argv, '--stt-url', DEFAULT_STT_URL)
  const all = JSON.parse(readFileSync(here('./spoken-requests.json'), 'utf8')) as Request[]
  const only = onlyArg(argv)
  const file = here(`./results/spoken-${label}.json`)
  if (only && !argv.includes('--force') && existsSync(file)) {
    const have = (JSON.parse(readFileSync(file, 'utf8')) as RunFile).rows.length
    if (have >= all.length) throw new Error(`${label} already has a full run of ${have} rows: use another --label or add --force`)
  }

  const llm = pickLlm({ ...process.env, LLM_PROVIDER: 'claude-cli', ANTHROPIC_API_KEY: '' })
  if (!llm) throw new Error('No provider: the claude CLI stand-in was not selected')
  await checkVoices()
  const requests = only ? all.filter(r => only.has(r.id)) : all
  for (const r of requests) if (r.expect.check) runCheck(r.expect.check, { kind: 'none' }) // unknown name: fail before any audio

  const dir = mkdtempSync(join(tmpdir(), 'spoken-eval-'))
  const rows: Row[] = []
  try {
    for (const r of requests) {
      let row: Row
      try {
        row = await runOne(dir, r, llm, sttUrl)
      } catch (e) {
        // One bad request must not lose the run.
        row = {
          id: r.id, area: r.area, say: r.say, voice: r.voice, rate: r.rate, noise: r.noise,
          expectKind: r.expect.kind, ...(r.expect.check ? { expectCheck: r.expect.check } : {}),
          transcript: '', wer: 1, sttSeconds: 0, genSeconds: 0, kind: 'error', attempts: 0,
          pass: false, cause: 'generation_error', checkResult: null, lintLeft: [], slow: false,
          errors: [`runner: ${(e as Error).message}`],
        }
      }
      rows.push(row)
      const flags = [row.slow ? 'slow' : '', row.lintLeft.length ? 'lint_left' : ''].filter(Boolean).join(' ')
      console.log(
        `${r.id}/${all.length} ${row.kind} ${row.pass ? 'pass' : `FAIL ${row.cause}`} wer ${row.wer.toFixed(2)} stt ${row.sttSeconds.toFixed(1)}s gen ${row.genSeconds.toFixed(1)}s${flags ? ` ${flags}` : ''} | ${r.say}`,
      )
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  const run: RunFile = { label, sttUrl, commit, provider: llm.name, model: modelOf(), date: new Date().toISOString().slice(0, 10), rows }
  mkdirSync(here('./results/'), { recursive: true })
  writeFileSync(file, JSON.stringify(run, null, 2) + '\n')
  writeReport()
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
