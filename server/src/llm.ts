// One small seam between generateApp and whichever model answers.
//
// Why no structured outputs (output_config.format): the app spec has objects
// with dynamic keys (`state`, `pages`, `args`), and structured outputs require
// `additionalProperties: false` on every object. validateSpec is the gate
// instead, plus one repair round in generate.ts.

import Anthropic from '@anthropic-ai/sdk'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'

export interface Llm {
  name: string
  /** maxTokens: optional output cap, used only by ask. Without it generate's behaviour is unchanged. */
  text(input: { system: string; user: string; maxTokens?: number }): Promise<string>
}

/** Cheapest model first (owner's explicit choice); override with GENERATE_MODEL. */
export const DEFAULT_MODEL = 'claude-haiku-5-5'
export const modelOf = (env: NodeJS.ProcessEnv = process.env) => env.GENERATE_MODEL || DEFAULT_MODEL

export function pickLlm(env: NodeJS.ProcessEnv = process.env): Llm | null {
  if (env.ANTHROPIC_API_KEY) return anthropicLlm(env.ANTHROPIC_API_KEY, modelOf(env))
  if (env.LLM_PROVIDER === 'claude-cli') return claudeCliLlm(modelOf(env))
  return null
}

function anthropicLlm(apiKey: string, model: string): Llm {
  const client = new Anthropic({ apiKey })
  return {
    name: `anthropic:${model}`,
    async text({ system, user, maxTokens }) {
      let msg: Anthropic.Message
      try {
        msg = await client.messages.create({
          model,
          max_tokens: maxTokens ?? 16000,
          output_config: { effort: 'low' },
          system,
          messages: [{ role: 'user', content: user }],
        })
      } catch (e) {
        throw new Error(describeApiError(e))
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
  if (e instanceof Anthropic.BadRequestError) return `Anthropic rejected the request: ${e.message}`
  if (e instanceof Anthropic.RateLimitError) return 'Anthropic rate limit reached, try again shortly'
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach Anthropic'
  if (e instanceof Anthropic.APIError) return `Anthropic error ${e.status ?? ''}: ${e.message}`
  return (e as Error).message
}

/** Development stand-in: runs the local Claude Code CLI as the model.
 * No --bare: that mode refuses OAuth and needs an API key, which is exactly
 * what this provider exists to avoid. The other flags keep the session bare
 * enough: no tools, no saved session, no MCP servers, no skills. */
function claudeCliLlm(model: string): Llm {
  return {
    name: `claude-cli:${model}`,
    text: ({ system, user }) =>
      new Promise((resolve, reject) => {
        const args = [
          '-p',
          '--model', model,
          '--system-prompt', system,
          '--tools', '',
          '--output-format', 'json',
          '--no-session-persistence',
          '--setting-sources', '',
          '--strict-mcp-config',
          '--disable-slash-commands',
        ]
        // spawn with an args array: nothing goes through a shell. The user text
        // goes on stdin so it cannot be read as a flag.
        const child = spawn('claude', args, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], timeout: 120_000 })
        let out = ''
        let err = ''
        child.stdout.on('data', d => (out += d))
        child.stderr.on('data', d => (err += d))
        child.on('error', reject)
        child.on('close', code => {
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
