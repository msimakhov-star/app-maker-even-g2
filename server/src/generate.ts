// Turns a spoken request into a validated reply: an app spec, one question,
// or an honest refusal. Nothing the model writes is ever executed: every spec
// and every `closest` goes through validateSpec before it leaves this file.

import { readFileSync } from 'node:fs'
import { EXAMPLES, LIMITS, validateSpec, type AppSpec } from '@appmaker/shared'
import { pickLlm, type Llm } from './llm.ts'

export type GenerateReply =
  | { kind: 'spec'; spec: AppSpec; missing: string[] }
  | { kind: 'question'; question: string; options: string[] }
  | { kind: 'cannot'; reason: string; closest?: AppSpec; missing: string[] }
  | { kind: 'error'; errors: string[] }

export type GenerateInput = { request: string; current?: unknown; answer?: string }
export type GenerateResult = GenerateReply & { attempts: number }

const QUESTION_CHARS = 120
const OPTION_CHARS = 64
const REASON_CHARS = 120

// ---- prompt ---------------------------------------------------------------------

// Read once at startup so the model always sees the contract as it is on disk.
const SPEC_TS = readFileSync(new URL('../../shared/src/spec.ts', import.meta.url), 'utf8')

export function buildSystemPrompt(specSource = SPEC_TS): string {
  return `You build tiny apps for monochrome smart glasses. A person says what they want, and you answer with a JSON app spec that our runtime interprets. You write data, never code.

THE DEVICE
- Screen 576x288, one fixed font, monochrome green. Text and lists only. No emoji, no images.
- Input: tap, swipe up, swipe down, and a contextual menu. Double tap (exit) and long press (voice) are reserved.
- The user sees one small screen at a time, so keep text short.

THE SPEC FORMAT (this is the full TypeScript source of the contract)
${specSource}

LIMITS (JSON)
${JSON.stringify(LIMITS)}

EXAMPLE SPECS (all valid)
${Object.entries(EXAMPLES)
  .map(([n, s]) => `${n}:\n${JSON.stringify(s)}`)
  .join('\n\n')}

WHAT THE GLASSES CANNOT DO
- Run, count down or notify while the app is closed (nothing runs in the background).
- Use the camera, play sound, or show images.
- Real-time games or anything that needs fast animation.
- Read other apps' notifications.
- Fetch live web data (bus times, scores, weather, prices).
- Anything the spec has no action for. If no action in the spec can do it, you cannot build it. Never fake a capability.

HOW TO BUILD
- Step-by-step content (a recipe, a routine, a list of exercises) is one page per step: swipe up goes to the next page, swipe down to the previous. Never try to step through items by setting one state key.
- You may write the content yourself (recipe steps, phrases, a packing list) and do sums yourself. Put the finished text in the spec.
- A list the wearer adds to or ticks off is a list state key plus a list container with itemsFrom (and ticks: true for tick boxes, with tick in onSelect). Add by voice with listen, then push.
- A timer is a number state key of seconds plus a page countdown, shown with {key:mmss}. It runs only while the app is open on that page.
- Anything random is pick.
- Every label on screen must be true. Never show "Tap: start" if a tap cannot start anything, and never show a time that does not count down.

HOW TO ANSWER
Prefer building a simpler, honest version over refusing. But if the heart of the request cannot really work (a reminder while the app is closed, live bus times, reading a receipt with a camera), do not build a mock that pretends: answer "cannot" and offer the closest honest app. Answer with ONE JSON object and nothing else (no prose, no code fence). Three shapes:

{"kind":"spec","spec":{...},"missing":[...]}
{"kind":"question","question":"...","options":["...","..."]}
{"kind":"cannot","reason":"...","closest":{...spec...},"missing":[...]}

- question: only when the request is truly ambiguous. At most one question, ${QUESTION_CHARS} characters at most, with 2 or 3 options of ${OPTION_CHARS} characters at most. If the input already contains an answer from the user, you may not ask again: build.
- cannot: "reason" is one line of plain words, ${REASON_CHARS} characters at most. "closest" is the nearest app that CAN be built and that the person would actually use, as a full valid spec. Leave it out if nothing close is useful.
- missing: short tags for capabilities you wished the spec had. Use this vocabulary where one fits: list_state, voice_input, timer, condition, indexing, random, math, background, image, sound, camera, live_data, realtime_game, or other:<two words>. Also fill it on a "spec" reply when the app is a compromise. Use [] when nothing was missing.
- When the user asks to change an existing app, return the full changed spec, not a patch.`
}

export function buildUserPrompt({ request, current, answer }: GenerateInput): string {
  const parts: string[] = []
  if (current !== undefined) {
    parts.push(`Change this existing app.\nCurrent spec:\n${JSON.stringify(current)}\n\nRequested change: ${request}`)
  } else parts.push(`Request: ${request}`)
  if (answer) parts.push(`The user already answered your clarifying question with: ${answer}\nDo not ask another question.`)
  return parts.join('\n\n')
}

// ---- parsing --------------------------------------------------------------------

/** Pulls the outermost JSON object out of text that may have fences or chatter. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  if (start < 0) throw new Error('no JSON object in the answer')
  // Walk to the matching brace instead of the last one: chatter after the
  // object may contain braces of its own.
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return JSON.parse(text.slice(start, i + 1))
  }
  throw new Error('unterminated JSON object in the answer')
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function tags(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string').slice(0, 10) : []
}

type Envelope =
  | { kind: 'spec'; spec: unknown; missing: string[] }
  | { kind: 'question'; question: string; options: string[] }
  | { kind: 'cannot'; reason: string; closest?: unknown; missing: string[] }

/** Checks the envelope by hand. Errors are written so the model can be shown them. */
export function parseEnvelope(raw: unknown, hasAnswer: boolean): { ok: true; env: Envelope } | { ok: false; errors: string[] } {
  if (!isObj(raw)) return { ok: false, errors: ['answer: must be a JSON object'] }
  if (raw.kind === 'spec') {
    if (!isObj(raw.spec)) return { ok: false, errors: ['spec: must be an object'] }
    return { ok: true, env: { kind: 'spec', spec: raw.spec, missing: tags(raw.missing) } }
  }
  if (raw.kind === 'question') {
    if (hasAnswer) return { ok: false, errors: ['question: the user already answered, a second question is not allowed'] }
    const { question, options } = raw
    const errors: string[] = []
    if (typeof question !== 'string' || !question.trim() || question.length > QUESTION_CHARS) errors.push(`question: 1 to ${QUESTION_CHARS} characters`)
    if (!Array.isArray(options) || options.length < 2 || options.length > 3) errors.push('options: 2 or 3 strings')
    else if (options.some(o => typeof o !== 'string' || !o.trim() || o.length > OPTION_CHARS)) errors.push(`options: each 1 to ${OPTION_CHARS} characters`)
    if (errors.length) return { ok: false, errors }
    return { ok: true, env: { kind: 'question', question: question as string, options: options as string[] } }
  }
  if (raw.kind === 'cannot') {
    const { reason } = raw
    if (typeof reason !== 'string' || !reason.trim() || reason.length > REASON_CHARS || reason.includes('\n'))
      return { ok: false, errors: [`reason: one line, 1 to ${REASON_CHARS} characters`] }
    return { ok: true, env: { kind: 'cannot', reason, closest: raw.closest, missing: tags(raw.missing) } }
  }
  return { ok: false, errors: ['kind: must be "spec", "question" or "cannot"'] }
}

// ---- the flow -------------------------------------------------------------------

type Checked = { ok: true; reply: GenerateReply } | { ok: false; errors: string[] }

function check(text: string, hasAnswer: boolean): Checked {
  let raw: unknown
  try {
    raw = extractJson(text)
  } catch (e) {
    return { ok: false, errors: [`answer: not valid JSON (${(e as Error).message})`] }
  }
  const parsed = parseEnvelope(raw, hasAnswer)
  if (!parsed.ok) return parsed
  const { env } = parsed
  if (env.kind === 'question') return { ok: true, reply: env }
  if (env.kind === 'spec') {
    const v = validateSpec(env.spec)
    return v.ok ? { ok: true, reply: { kind: 'spec', spec: v.spec, missing: env.missing } } : { ok: false, errors: v.errors }
  }
  // An invalid closest is dropped, not repaired: the refusal itself is still true.
  const closest = env.closest === undefined ? undefined : validateSpec(env.closest)
  return {
    ok: true,
    reply: { kind: 'cannot', reason: env.reason, missing: env.missing, ...(closest?.ok ? { closest: closest.spec } : {}) },
  }
}

export async function generateApp(input: GenerateInput, llm: Llm | null = pickLlm()): Promise<GenerateResult> {
  if (!llm) return { ...(await stub(input.request)), attempts: 1 }

  const system = buildSystemPrompt()
  const user = buildUserPrompt(input)
  const hasAnswer = Boolean(input.answer)

  const first = await llm.text({ system, user })
  const a = check(first, hasAnswer)
  if (a.ok) return { ...a.reply, attempts: 1 }

  const repairUser = `${user}\n\nYour previous answer was:\n${first}\n\nIt was rejected for these reasons:\n${a.errors.map(e => `- ${e}`).join('\n')}\n\nAnswer again with ONE corrected JSON object and nothing else.`
  const second = await llm.text({ system, user: repairUser })
  const b = check(second, hasAnswer)
  return b.ok ? { ...b.reply, attempts: 2 } : { kind: 'error', errors: b.errors, attempts: 2 }
}

// ---- stub (no model configured) -------------------------------------------------

const KEYWORDS: [RegExp, string][] = [
  [/carbonara|recipe|cook|step/i, 'carbonara'],
  [/coin|flip|dice|random/i, 'coin-flip'],
  [/timer|rest|pomodoro|countdown/i, 'rest-timer'],
  [/shop|list|grocer|packing/i, 'shopping-list'],
  [/late|telegram|group|tell/i, 'running-late'],
  [/push|count|rep/i, 'push-ups'],
]

async function stub(request: string): Promise<GenerateReply> {
  const match = KEYWORDS.find(([re]) => re.test(request))?.[1] ?? 'push-ups'
  const v = validateSpec(EXAMPLES[match])
  return v.ok ? { kind: 'spec', spec: v.spec, missing: [] } : { kind: 'error', errors: v.errors }
}
