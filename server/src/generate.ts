// Turns a spoken request into a validated reply: an app spec, one question,
// or an honest refusal. Nothing the model writes is ever executed: every spec
// and every `closest` goes through validateSpec before it leaves this file.

import { readFileSync } from 'node:fs'
import { EXAMPLES, GESTURES, LIMITS, validateSpec, type AppSpec, type Countdown, type Page } from '@appmaker/shared'
import { DEADLINE_MS, pickLlm, type Llm } from './llm.ts'
import { lintSpec } from './lint.ts'

export type GenerateReply =
  | { kind: 'spec'; spec: AppSpec; missing: string[] }
  | { kind: 'question'; question: string; options: string[] }
  | { kind: 'cannot'; reason: string; closest?: AppSpec; missing: string[] }
  | { kind: 'error'; errors: string[] }

export type GenerateInput = { request: string; current?: unknown; answer?: string }
/** lint.first: what the first valid answer got wrong on screen. lint.left: what the final answer still gets wrong.
 * firstErrors: why the first answer was rejected (parse or validation errors), present only when it was.
 * The eval records it: without it a first-time miss in the tally has no known cause (#83). */
export type GenerateResult = GenerateReply & { attempts: number; lint?: { first: string[]; left: string[] }; firstErrors?: string[] }
/** budgetMs: total time for the model calls. minRepairMs: a repair round needs at least this much left. */
export type GenerateOptions = { examples?: boolean; budgetMs?: number; minRepairMs?: number }
/** A repair call takes as long as the first (typically 5 to 10 s, the slowest seen about 30 s), so less than this is a gamble. */
export const MIN_REPAIR_MS = 15_000

const REQUEST_CHARS = 500
const ANSWER_CHARS = 64

const QUESTION_CHARS = 120
const OPTION_CHARS = 64
const REASON_CHARS = 120

// ---- prompt ---------------------------------------------------------------------

// Read once at startup so the model always sees the contract as it is on disk.
const SPEC_TS = readFileSync(new URL('../../shared/src/spec.ts', import.meta.url), 'utf8')

/** The examples are shown with state as their LAST field, and the model is told to write it last.
 * Measured 26 Nov (#83): writing state first, the model filled a packing or leaving-the-house list
 * with items, closed state, and only then wrote the shopping-list menu whose listen needs "heard",
 * which state no longer had: 4 of 8 checklist and packing-list first answers rejected. With a prompt
 * rule alone, still 5 of 6 packing lists; with state last, 0 of 6 lost "heard" (the misses left were
 * closer slips, handled in extractJson and parseEnvelope). Key order means nothing to the validator
 * or the runtime.
 * The current spec in an edit is shown as it is: with state last there, "Count down from 20" came
 * back unchanged 1 of 8 times against 0 of 8 as it is, and edits declare their keys already. */
function stateLast(spec: unknown): unknown {
  if (!isObj(spec) || !('state' in spec)) return spec
  const { state, ...rest } = spec
  return { ...rest, state }
}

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
  .map(([n, s]) => `${n}:\n${JSON.stringify(stateLast(s))}`)
  .join('\n\n')}

WHAT THE GLASSES CANNOT DO
- Run, count down or notify while the app is closed (nothing runs in the background). The one exception: telegram.remind, where the SERVER sends a Telegram message later. Use it for "remind me in N minutes" and nothing else that needs to happen later.
- Use the camera, play sound, or show images.
- Real-time games or anything that needs fast animation.
- Read other apps' notifications.
- Fetch live web data (bus times, scores, weather, prices).
- Turn spoken words into a number. listen stores words as text, so it cannot add up prices or amounts the wearer says.
- Anything the spec has no action for. If no action in the spec can do it, you cannot build it. Never fake a capability.

HOW TO BUILD
- Step-by-step content (a recipe, a routine, a list of exercises) is one page per step: swipe up goes to the next page, swipe down to the previous.
- Short items the wearer reads at a glance (phrases, swaps, ideas, a packing list) are ONE page with a list container, each item under 64 characters, not one page per item. A phrase and its translation together are one item, so keep both short. Fewer pages also means the app is ready sooner. Never try to step through items by setting one state key.
- You may write the content yourself (recipe steps, phrases, a packing list) and do sums yourself. Put the finished text in the spec.
- A list the wearer adds to or ticks off is a list state key plus a list container with itemsFrom (and ticks: true for tick boxes, with tick in onSelect). Add by voice with listen, then push.
- Write "state" as the LAST field of the spec, after "pages", as in the examples. It must hold a starting value for every key the pages use. listen, pick, call and ask_ai write into a STRING key, for example "heard": "", which a list filled with starting items still needs when its menu adds by voice.
- Starting items of a list go in state, never in push actions: a handler has at most ${LIMITS.actionsPerHandler} actions. To start a checklist over, use untick_all.
- A timer is a number state key of seconds plus a page countdown, shown with {key:mmss}. It runs only while the app is open on that page.
- A timer with phases (work then rest, breathe in then hold then out) is one page per phase: each countdown's then sets the next time and goes to the next page, exactly as in the intervals example.
- Anything random is pick.
- The menu opens with a gesture the screen does not show (tap, then hold). So a page with a menu says so in a line that is always on screen (the title or a hint line, never only a list's empty text): "Menu: tap, then hold". Keep what the wearer does every time on tap or a swipe, and use the menu for the rest.
- "Remind me in 10 minutes to X" is a call to telegram.remind with args minutes and text, confirm true, into a status key. Never fake a reminder with a countdown: a countdown stops when the app closes. telegram.send and notion.append always need args.text. A templated minutes is exactly "{key}" for a number state key.
- A page whose tap sends or saves (a call with confirm) shows its result in a status line AND keeps a hint line on screen saying what a tap does, for example "Tap: send to the group". A bare result line leaves the wearer guessing.
- Every label on screen must be true. Never show "Tap: start" if a tap cannot start anything, and never show a time that does not count down.

HOW TO ANSWER
Prefer building a simpler, honest version over refusing. But if the heart of the request cannot really work (an alarm that rings on the glasses while the app is closed, live bus times, reading a receipt with a camera), do not build a mock that pretends: answer "cannot" and offer the closest honest app. Answer with ONE JSON object and nothing else (no prose, no code fence). Three shapes:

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
  } else parts.push(`Request (from speech to text): ${request}`)
  // Seen on main, 25 Nov: "A rest timer for ninety seconds" came back as "Arrest timer", and the
  // app was named ARREST. The wearer sees the transcript, so the app should follow what they meant.
  parts.push('The request was spoken, so a word may be misheard. Build what the person most likely meant, and name the app for that meaning, not for a misheard word (for example "arrest timer" means a rest timer).')
  // A request phrased as a question ("What can I use instead of buttermilk?") was answered in prose
  // in 2 of 3 runs, which cost a whole repair round. The answer belongs inside the app.
  parts.push('Treat this as a request for an app, even when it is phrased as a question. If it names no task at all ("a tracker", "something for the kids", "help me with my day"), ask your one question. Reply with one JSON object only (spec, question or cannot), never with a plain-text answer.')
  if (answer) parts.push(`The user already answered your clarifying question with: ${answer}\nDo not ask another question.`)
  return parts.join('\n\n')
}

// ---- parsing --------------------------------------------------------------------

/** Pulls the outermost JSON object out of text that may have fences or chatter. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  if (start < 0) throw new Error('no JSON object in the answer')
  const body = text.slice(start)
  const end = closingBrace(body)
  const plain = end < 0 ? undefined : parsed(body.slice(0, end + 1))
  // An object that parses is returned as it is, unless a comma and a quoted key follow it: then it may
  // have been closed early and the repair below gets the first try. If that repair does not give a
  // clean answer, the plain parse stands, so a valid answer is never rejected because of chatter.
  if (plain && !EARLY_CLOSE.test(body.slice(end + 1))) return plain.value
  // A spec rebuilt here still goes through validateSpec like any other.
  const rebuilt = parsed(closeBrackets(body))
  // Over a valid plain parse the repair may only add members, never change one: a trailing
  // `,"state":{...}` after a spec that already has state must not overwrite it.
  if (rebuilt && hasOnlyKnownFields(rebuilt.value) && (!plain || onlyAdds(plain.value, rebuilt.value))) return rebuilt.value
  if (plain) return plain.value
  // Let the parser report its own error for a broken object.
  if (end >= 0) JSON.parse(body.slice(0, end + 1))
  throw new Error('unterminated JSON object in the answer')
}

/** True when `b` holds everything `a` holds, unchanged, and at most adds keys to objects. */
function onlyAdds(a: unknown, b: unknown): boolean {
  if (isObj(a) && isObj(b)) return Object.keys(a).every(k => k in b && onlyAdds(a[k], b[k]))
  return JSON.stringify(a) === JSON.stringify(b)
}

/** JSON.parse that returns undefined instead of throwing, also for a missing input. */
function parsed(s: string | undefined): { value: unknown } | undefined {
  if (s === undefined) return undefined
  try {
    return { value: JSON.parse(s) }
  } catch {
    return undefined
  }
}

// satisfies Record<keyof X, 1> fails to compile when the contract gains or loses a field, so a
// contract PR cannot leave these lists behind and make every rebuilt answer that uses the field fail.
const SPEC_KEYS = Object.keys({ version: 1, name: 1, about: 1, state: 1, start: 1, pages: 1 } satisfies Record<keyof AppSpec, 1>)
const PAGE_KEYS = Object.keys({ containers: 1, on: 1, menu: 1, countdown: 1 } satisfies Record<keyof Page, 1>)
const COUNTDOWN_KEYS = Object.keys({ key: 1, then: 1 } satisfies Record<keyof Countdown, 1>)

const onlyKeys = (v: unknown, known: readonly string[]) => !isObj(v) || Object.keys(v).every(k => known.includes(k))

/** A rebuilt answer is accepted only when every key of the spec, its pages, their `on` and their
 * countdowns is a known field. A closer inserted in the wrong place moves later members into the
 * wrong object (a swapped `]` for `}` makes swipe_down and tap keys of the page), and validateSpec
 * ignores unknown keys, so the spec would pass with handlers silently gone. The envelope keeps its
 * own keys (kind, missing, a state that sits beside spec). */
function hasOnlyKnownFields(value: unknown): boolean {
  if (!isObj(value)) return true
  const spec = value.kind === 'spec' ? value.spec : value.kind === 'cannot' ? value.closest : value.kind === undefined ? value : undefined
  if (!isObj(spec)) return true
  if (!onlyKeys(spec, SPEC_KEYS)) return false
  if (!isObj(spec.pages)) return true
  return Object.values(spec.pages).every(
    page =>
      onlyKeys(page, PAGE_KEYS) &&
      (!isObj(page) || (onlyKeys(page.on, GESTURES) && onlyKeys(page.countdown, COUNTDOWN_KEYS))),
  )
}

const EARLY_CLOSE = /^\s*,\s*"/

/** Index of the brace that closes the object opening at text[0], or -1. It walks to the matching
 * brace instead of the last one: chatter after the object may contain braces of its own. */
function closingBrace(text: string): number {
  let depth = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i
  }
  return -1
}

/** Rebuilds the closing brackets of a JSON object from its opening ones, or undefined if that cannot help.
 * Measured 26 Nov (#83): at the end of a deep spec the model now and then writes `"]}}}}` where
 * `"]}]}}}` was meant, so the containers array is never closed, and the repair answer can repeat it
 * (that is how one tally run ended in an error). The content is complete; only a closer is missing
 * or swapped. Nothing but closers is added, and only where an opened bracket is still waiting. */
export function closeBrackets(text: string): string | undefined {
  const open: string[] = []
  let out = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (inString) {
      out += c
      if (c === '\\') out += text[++i] ?? ''
      else if (c === '"') inString = false
    } else if (c === '}' || c === ']') {
      if (!open.includes(c)) return undefined
      // A closer that would end the object while a comma and a quoted key follow is one too many
      // (seen 26 Nov, #83, with state written last: a bare spec closed after pages, so `,"state":{...}`
      // was lost as chatter). Nothing else can follow a finished object that way, so it is skipped.
      if (open.lastIndexOf(c) === 0 && EARLY_CLOSE.test(text.slice(i + 1))) continue
      // The closers the model left out go in front of this one.
      while (open.at(-1) !== c) out += open.pop()
      out += open.pop()
      if (!open.length) return out
    } else {
      out += c
      if (c === '"') inString = true
      else if (c === '{') open.push('}')
      else if (c === '[') open.push(']')
    }
  }
  // Cut off inside a string, or right after a bare value (`"left":3` where 30 was coming), is real
  // truncation: the value is unknown, so closing the brackets would invent a wrong one.
  const trimmed = out.replace(/[\s`]+$/, '')
  if (inString || !/["}\]]$/.test(trimmed)) return undefined
  return trimmed + open.reverse().join('')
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
  // The examples in the prompt are bare specs, and now and then the model copies that shape and
  // leaves the envelope out (1 answer in 6 in a measured run). It is still the app that was asked
  // for, so it is taken as one. Rejecting it would cost a whole repair round for nothing.
  if (raw.kind === undefined && isObj(raw.pages) && isObj(raw.state))
    return { ok: true, env: { kind: 'spec', spec: raw, missing: [] } }
  if (raw.kind === 'spec') {
    if (!isObj(raw.spec)) return { ok: false, errors: ['spec: must be an object'] }
    // state is written last (see stateLast), and now and then one closing brace too many puts it
    // beside spec in the envelope instead of inside it (1 in 6 on the leaving-the-house checklist,
    // 26 Nov). It is still this app's state, so it goes back in; validateSpec checks it as usual.
    if (raw.spec.state === undefined && isObj(raw.state))
      return { ok: true, env: { kind: 'spec', spec: { ...raw.spec, state: raw.state }, missing: tags(raw.missing) } }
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

type Checked = { ok: true; reply: GenerateReply; lint: string[] } | { ok: false; errors: string[] }

/** Findings as lines for the model. A refusal's closest app is linted too: the person may build it. */
function lintLines(reply: GenerateReply): string[] {
  const spec = reply.kind === 'spec' ? reply.spec : reply.kind === 'cannot' ? reply.closest : undefined
  if (!spec) return []
  const prefix = reply.kind === 'cannot' ? 'closest.' : ''
  return lintSpec(spec).map(f => `${prefix}${f.path}: ${f.message}`)
}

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
  let reply: GenerateReply
  if (env.kind === 'question') reply = env
  else if (env.kind === 'spec') {
    const v = validateSpec(env.spec)
    if (!v.ok) return { ok: false, errors: v.errors }
    reply = { kind: 'spec', spec: v.spec, missing: env.missing }
  } else {
    // An invalid closest is dropped, not repaired: the refusal itself is still true.
    const closest = env.closest === undefined ? undefined : validateSpec(env.closest)
    reply = { kind: 'cannot', reason: env.reason, missing: env.missing, ...(closest?.ok ? { closest: closest.spec } : {}) }
  }
  return { ok: true, reply, lint: lintLines(reply) }
}

/** A refusal is true without its closest app, so a closest that still has on-screen lies after the
 * repair round is dropped rather than shown. Found by the spoken test: two closest apps said "Tap"
 * or "menu" with nothing behind it. A spec reply is kept: there it is the app or nothing. */
function dropLyingClosest(c: Extract<Checked, { ok: true }>): GenerateReply {
  return c.reply.kind === 'cannot' && c.lint.length ? { kind: 'cannot', reason: c.reply.reason, missing: c.reply.missing } : c.reply
}

const withLint = (first: string[], left: string[]) => (first.length || left.length ? { lint: { first, left } } : {})

/** Turns input problems into an error before any model call. Returns the validated `current`. */
function hardenInput(input: GenerateInput): { ok: true; request: string; current?: AppSpec } | { ok: false; errors: string[] } {
  const request = typeof input.request === 'string' ? input.request.trim() : ''
  if (request.length > REQUEST_CHARS) return { ok: false, errors: [`request: at most ${REQUEST_CHARS} characters`] }
  if (input.answer !== undefined && (typeof input.answer !== 'string' || !input.answer.trim() || input.answer.length > ANSWER_CHARS))
    return { ok: false, errors: [`answer: a non-empty string of at most ${ANSWER_CHARS} characters`] }
  if (input.current === undefined) return { ok: true, request }
  const v = validateSpec(input.current)
  if (!v.ok) return { ok: false, errors: ['current: not a valid app spec', ...v.errors.slice(0, 3)] }
  return { ok: true, request, current: v.spec }
}

// ---- the six example requests ---------------------------------------------------

const EXAMPLE_REQUESTS: Record<string, string> = {
  'Count my push-ups': 'push-ups',
  'Shopping list by voice': 'shopping-list',
  '30 second rest timer': 'rest-timer',
  'Flip a coin': 'coin-flip',
  "Tell my group I'm late": 'running-late',
  'Carbonara step by step': 'carbonara',
}

const normalise = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const EXAMPLE_BY_REQUEST = new Map(Object.entries(EXAMPLE_REQUESTS).map(([r, name]) => [normalise(r), name]))

/** Exact match only: "count my pushups" is a different request and goes to the model. */
function exampleFor(request: string): AppSpec | undefined {
  const name = EXAMPLE_BY_REQUEST.get(normalise(request))
  const v = name ? validateSpec(EXAMPLES[name]) : undefined
  return v?.ok ? v.spec : undefined
}

export async function generateApp(input: GenerateInput, llm: Llm | null = pickLlm(), opts: GenerateOptions = {}): Promise<GenerateResult> {
  const h = hardenInput(input)
  if (!h.ok) return { kind: 'error', errors: h.errors, attempts: 0 }
  const { request, current } = h

  if (opts.examples !== false && current === undefined && input.answer === undefined) {
    const spec = exampleFor(request)
    if (spec) return { kind: 'spec', spec, missing: [], attempts: 0 }
  }
  if (!llm) return { ...(await stub(request)), attempts: 1 }

  const system = buildSystemPrompt()
  const user = buildUserPrompt({ request, current, answer: input.answer })
  const hasAnswer = Boolean(input.answer)

  const started = Date.now()
  const budgetMs = opts.budgetMs ?? DEADLINE_MS.generate
  const first = await llm.text({ system, user, budgetMs })
  const a = check(first, hasAnswer)
  if (a.ok && !a.lint.length) return { ...a.reply, attempts: 1 }

  const problem = a.ok
    ? `The spec is valid, but these things on screen are not true:\n${a.lint.map(e => `- ${e}`).join('\n')}`
    : `It was rejected for these reasons:\n${a.errors.map(e => `- ${e}`).join('\n')}`
  const repairUser = `${user}\n\nYour previous answer was:\n${first}\n\n${problem}\n\nAnswer again with ONE corrected JSON object and nothing else.`
  const firstLint = a.ok ? a.lint : []
  const firstErrors = a.ok ? {} : { firstErrors: a.errors }

  // The first answer was fine apart from lint: a missing or failed extra call must not cost the person their app.
  const keepFirst = (ok: Extract<Checked, { ok: true }>) => ({ ...dropLyingClosest(ok), attempts: 2, ...withLint(firstLint, firstLint) })
  const left = budgetMs - (Date.now() - started)
  if (left < (opts.minRepairMs ?? MIN_REPAIR_MS)) {
    if (a.ok) return { ...keepFirst(a), attempts: 1 }
    return { kind: 'error', errors: ['The model ran out of time to fix the app, try again'], attempts: 1, ...firstErrors }
  }

  let second: string
  try {
    second = await llm.text({ system, user: repairUser, budgetMs: left })
  } catch (e) {
    if (a.ok) return keepFirst(a)
    throw e
  }
  const b = check(second, hasAnswer)
  if (b.ok) return { ...dropLyingClosest(b), attempts: 2, ...withLint(firstLint, b.lint), ...firstErrors }
  // Lint can only ever cost one more round, never the app itself.
  if (a.ok) return keepFirst(a)
  return { kind: 'error', errors: b.errors, attempts: 2, ...firstErrors }
}

// ---- stub (no model configured) -------------------------------------------------

const KEYWORDS: [RegExp, string][] = [
  [/carbonara|recipe|cook|step/i, 'carbonara'],
  [/coin|flip|dice|random/i, 'coin-flip'],
  [/timer|rest|pomodoro|countdown/i, 'rest-timer'],
  [/shop|list|grocer|packing/i, 'shopping-list'],
  [/remind/i, 'remind-me'],
  [/late|telegram|group|tell/i, 'running-late'],
  [/push|count|rep/i, 'push-ups'],
]

async function stub(request: string): Promise<GenerateReply> {
  const match = KEYWORDS.find(([re]) => re.test(request))?.[1] ?? 'push-ups'
  const v = validateSpec(EXAMPLES[match])
  return v.ok ? { kind: 'spec', spec: v.spec, missing: [] } : { kind: 'error', errors: v.errors }
}
