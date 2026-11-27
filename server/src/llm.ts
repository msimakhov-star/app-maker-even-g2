// One small seam between generateApp and whichever model answers.
//
// Why no structured outputs (output_config.format): the app spec has objects
// with dynamic keys (`state`, `pages`, `args`), and structured outputs require
// `additionalProperties: false` on every object. validateSpec is the gate
// instead, plus one repair round in generate.ts.

import Anthropic from '@anthropic-ai/sdk'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { PublicError } from './body.ts'

export interface Llm {
  name: string
  /** maxTokens: optional output cap, used only by ask. Without it generate's behaviour is unchanged.
   * budgetMs: the most this call may take in total, retries included; it ends sooner than the per-call timeout when smaller. */
  text(input: { system: string; user: string; maxTokens?: number; budgetMs?: number }): Promise<string>
}

/** Cheapest model first (owner's explicit choice); override with GENERATE_MODEL. */
export const DEFAULT_MODEL = 'claude-haiku-5-5'
export const modelOf = (env: NodeJS.ProcessEnv = process.env) => env.GENERATE_MODEL || DEFAULT_MODEL

/** A wearer watching "Making your app..." cannot wait the SDK's 10 minute default. */
export const DEFAULT_TIMEOUT_MS = 30_000
/** The CLI has a slow start, so it never gets less than this. */
export const CLI_MIN_TIMEOUT_MS = 60_000

/** Total time an endpoint may spend on the model. The glasses give up after 60 s (generate) and 30 s (ask)
 * in runtime/src/api.ts; this leaves 10 s and 5 s for the network, so the server never works (and bills)
 * for an answer nobody is waiting for. A budget beats the per-call timeouts above, the CLI floor included. */
export const DEADLINE_MS = { generate: 50_000, ask: 25_000 } as const

export function timeoutOf(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.LLM_TIMEOUT_MS)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS
}
export const cliTimeoutOf = (env: NodeJS.ProcessEnv = process.env) => Math.max(CLI_MIN_TIMEOUT_MS, timeoutOf(env))

export function pickLlm(env: NodeJS.ProcessEnv = process.env): Llm | null {
  if (env.ANTHROPIC_API_KEY) {
    // TypeScript SDK timeouts are milliseconds. One retry: a retry that also times out would double the wait.
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: timeoutOf(env), maxRetries: 1 })
    return anthropicLlm(env.ANTHROPIC_API_KEY, modelOf(env), client, env)
  }
  if (env.LLM_PROVIDER === 'claude-cli') return claudeCliLlm(modelOf(env), cliTimeoutOf(env))
  return null
}

/** LLM_THINKING=off sends thinking: disabled. Measured through the CLI on 25 Nov: on a timer app
 * the model wrote about 2,000 output tokens of which about 450 were the answer, 10 seconds
 * against 2. So this is the largest speed-up available, and also the one that can cost quality:
 * rerun the tally (npm run eval -w server) with it before trusting it. Default is the model's own
 * adaptive thinking. Claude Haiku 5.5 accepts disabled at low effort; some larger models reject it. */
export const thinkingOff = (env: NodeJS.ProcessEnv = process.env) => env.LLM_THINKING === 'off'

/** The only part of the SDK client this file uses, so a test can pass a fake. */
export interface MessagesClient {
  messages: { create(body: Anthropic.MessageCreateParamsNonStreaming, options?: { signal?: AbortSignal }): Promise<Anthropic.Message> }
}

export function anthropicLlm(
  apiKey: string,
  model: string,
  client: MessagesClient = new Anthropic({ apiKey, timeout: timeoutOf(), maxRetries: 1 }),
  env: NodeJS.ProcessEnv = process.env,
): Llm {
  return {
    name: `anthropic:${model}`,
    async text({ system, user, maxTokens, budgetMs }) {
      let msg: Anthropic.Message
      const started = Date.now()
      try {
        msg = await client.messages.create({
          model,
          max_tokens: maxTokens ?? 16000,
          output_config: { effort: 'low' },
          ...(thinkingOff(env) ? { thinking: { type: 'disabled' as const } } : {}),
          // The ~16 KB prompt is identical on every call, so cache it. Nothing per-request may go in this block.
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: user }],
        // One signal for the whole call: aborting it also stops the SDK's retry, which the per-attempt timeout cannot.
        }, budgetMs === undefined ? undefined : { signal: AbortSignal.timeout(budgetMs) })
      } catch (e) {
        // The full API message stays in the server log: it can carry request detail the wearer should not see.
        console.error(`[llm] Anthropic call failed: ${(e as Error).message}`)
        // A PublicError reaches the glasses as a short 503 ("rate limit reached, try again shortly"),
        // instead of the server's generic 500 (#55). The stop_reason errors below stay plain.
        throw new PublicError(describeApiError(e), 503)
      }
      // Numbers only: never the prompt or the answer.
      if (env.LLM_DEBUG) {
        const u = msg.usage
        console.log(
          `[llm] model=${model} ms=${Date.now() - started} input_tokens=${u.input_tokens} cache_creation_input_tokens=${u.cache_creation_input_tokens} cache_read_input_tokens=${u.cache_read_input_tokens} output_tokens=${u.output_tokens} stop_reason=${msg.stop_reason}`,
        )
      }
      if (msg.stop_reason === 'refusal') throw new Error('The model refused this request')
      // With an explicit cap the caller clips the text itself, so a cut-off is fine.
      if (msg.stop_reason === 'max_tokens' && maxTokens === undefined) throw new Error('The model ran out of output tokens before finishing the app')
      return msg.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('')
    },
  }
}

/** Most specific class first: the SDK's typed errors all extend APIError. */
export function describeApiError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'Anthropic rejected the API key'
  if (e instanceof Anthropic.NotFoundError) return 'Anthropic does not know this model, check GENERATE_MODEL'
  if (e instanceof Anthropic.BadRequestError) return 'Anthropic rejected the request'
  if (e instanceof Anthropic.RateLimitError) return 'Anthropic rate limit reached, try again shortly'
  // The timeout error extends APIConnectionError, so it must come first. An abort here is our own deadline signal.
  if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.RequestTimeoutError) return 'The model took too long to answer'
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach Anthropic'
  if (e instanceof Anthropic.APIError) return 'Anthropic had an error, try again'
  return (e as Error).message
}

/** Development stand-in: runs the local Claude Code CLI as the model.
 * No --bare: that mode refuses OAuth and needs an API key, which is exactly
 * what this provider exists to avoid. The other flags keep the session bare
 * enough: no tools, no saved session, no MCP servers, no skills. */
function claudeCliLlm(model: string, timeoutMs: number): Llm {
  return {
    name: `claude-cli:${model}`,
    text: ({ system, user, budgetMs }) =>
      new Promise((resolve, reject) => {
        const args = [
          '-p',
          '--model', model,
          '--system-prompt', system,
          '--tools', '',
          '--output-format', 'json',
          '--no-session-persistence',
          // Same effort as the API path, so the stand-in and the real thing are measured alike.
          '--effort', 'low',
          '--setting-sources', '',
          '--strict-mcp-config',
          '--disable-slash-commands',
        ]
        // spawn with an args array: nothing goes through a shell. The user text
        // goes on stdin so it cannot be read as a flag.
        const child = spawn('claude', args, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] })
        let out = ''
        let err = ''
        // Own timer instead of spawn's `timeout`: that sends SIGTERM, which a busy child can ignore,
        // and the close handler could not tell a timeout from a crash.
        let timedOut = false
        const timer = setTimeout(() => {
          timedOut = true
          child.kill('SIGKILL')
        }, budgetMs === undefined ? timeoutMs : Math.min(timeoutMs, budgetMs))
        child.stdout.on('data', d => (out += d))
        child.stderr.on('data', d => (err += d))
        child.on('error', e => {
          clearTimeout(timer)
          reject(e)
        })
        child.on('close', code => {
          clearTimeout(timer)
          if (timedOut) return reject(new Error('The model took too long to answer (claude CLI timed out)'))
          if (code !== 0 && !out) return reject(new Error(`claude CLI exited ${code}: ${err.slice(0, 300)}`))
          try {
            const j = JSON.parse(out) as { result?: unknown; is_error?: boolean }
            if (j.is_error || typeof j.result !== 'string') return reject(new Error(`claude CLI error: ${String(j.result ?? err).slice(0, 300)}`))
            resolve(j.result)
          } catch {
            reject(new Error(`claude CLI gave unreadable output: ${out.slice(0, 200)}`))
          }
        })
        child.stdin.end(user)
      }),
  }
}
