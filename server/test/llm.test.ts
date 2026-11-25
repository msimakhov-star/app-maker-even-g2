import { test } from 'node:test'
import assert from 'node:assert/strict'
import Anthropic from '@anthropic-ai/sdk'
import { anthropicLlm, describeApiError, pickLlm, timeoutOf, cliTimeoutOf, DEFAULT_MODEL, type MessagesClient } from '../src/llm.ts'

const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
type Body = Parameters<MessagesClient['messages']['create']>[0]

function fake(reply: Partial<Anthropic.Message>) {
  const calls: Body[] = []
  const client: MessagesClient = {
    messages: {
      async create(body) {
        calls.push(body)
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }], usage, ...reply } as Anthropic.Message
      },
    },
  }
  return { client, calls }
}

test('request: cached system block, user text, model, effort, default max_tokens', async () => {
  const { client, calls } = fake({})
  const out = await anthropicLlm('k', 'm1', client, {}).text({ system: 'SYS', user: 'USER' })
  assert.equal(out, 'ok')
  assert.deepEqual(calls[0], {
    model: 'm1',
    max_tokens: 16000,
    output_config: { effort: 'low' },
    system: [{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: 'USER' }],
  })
})

test('maxTokens is passed through', async () => {
  const { client, calls } = fake({})
  await anthropicLlm('k', 'm', client, {}).text({ system: 's', user: 'u', maxTokens: 300 })
  assert.equal(calls[0]!.max_tokens, 300)
})

test('refusal throws', async () => {
  const { client } = fake({ stop_reason: 'refusal' })
  await assert.rejects(anthropicLlm('k', 'm', client, {}).text({ system: 's', user: 'u' }), /refused/)
})

test('max_tokens throws without maxTokens, returns text with it', async () => {
  const { client } = fake({ stop_reason: 'max_tokens' })
  const llm = anthropicLlm('k', 'm', client, {})
  await assert.rejects(llm.text({ system: 's', user: 'u' }), /ran out of output tokens/)
  assert.equal(await llm.text({ system: 's', user: 'u', maxTokens: 5 }), 'ok')
})

test('text blocks are joined, other blocks skipped', async () => {
  const { client } = fake({
    content: [
      { type: 'thinking', thinking: 'hmm', signature: 'x' },
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
    ] as Anthropic.ContentBlock[],
  })
  assert.equal(await anthropicLlm('k', 'm', client, {}).text({ system: 's', user: 'u' }), 'ab')
})

test('a timeout surfaces as a short error', async () => {
  const client: MessagesClient = {
    messages: {
      create: async () => {
        throw new Anthropic.APIConnectionTimeoutError()
      },
    },
  }
  await assert.rejects(anthropicLlm('k', 'm', client, {}).text({ system: 's', user: 'u' }), /took too long/)
})

test('LLM_DEBUG logs one usage line, never the prompt or answer', async () => {
  const { client } = fake({ content: [{ type: 'text', text: 'SECRET_ANSWER' }] as Anthropic.ContentBlock[] })
  const lines: string[] = []
  const orig = console.log
  console.log = (...a: unknown[]) => void lines.push(a.join(' '))
  try {
    await anthropicLlm('k', 'm', client, { LLM_DEBUG: '1' }).text({ system: 'SECRET_PROMPT', user: 'u' })
    await anthropicLlm('k', 'm', client, {}).text({ system: 's', user: 'u' })
  } finally {
    console.log = orig
  }
  assert.equal(lines.length, 1)
  assert.match(lines[0]!, /model=m .*input_tokens=1 cache_creation_input_tokens=0 cache_read_input_tokens=0 output_tokens=1 stop_reason=end_turn/)
  assert.doesNotMatch(lines[0]!, /SECRET/)
})

test('describeApiError covers the chain, most specific first', () => {
  const h = new Headers()
  const mk = (status: number) => Anthropic.APIError.generate(status, { error: { message: 'boom' } }, 'boom', h)
  assert.match(describeApiError(mk(401)), /rejected the API key/)
  assert.match(describeApiError(mk(404)), /does not know this model/)
  assert.match(describeApiError(mk(400)), /rejected the request: .*boom/)
  assert.match(describeApiError(mk(429)), /rate limit/)
  assert.equal(describeApiError(new Anthropic.APIConnectionTimeoutError()), 'The model took too long to answer')
  assert.equal(describeApiError(mk(408)), 'The model took too long to answer')
  assert.equal(describeApiError(new Anthropic.APIConnectionError({ message: 'x' })), 'Could not reach Anthropic')
  assert.match(describeApiError(mk(500)), /Anthropic error 500/)
  assert.equal(describeApiError(new Error('plain')), 'plain')
})

test('pickLlm chooses the provider', () => {
  assert.equal(pickLlm({ ANTHROPIC_API_KEY: 'k' })!.name, `anthropic:${DEFAULT_MODEL}`)
  assert.equal(pickLlm({ ANTHROPIC_API_KEY: 'k', GENERATE_MODEL: 'x' })!.name, 'anthropic:x')
  assert.equal(pickLlm({ LLM_PROVIDER: 'claude-cli' })!.name, `claude-cli:${DEFAULT_MODEL}`)
  assert.equal(pickLlm({}), null)
})

test('timeouts: env value, default, CLI floor', () => {
  assert.equal(timeoutOf({}), 30000)
  assert.equal(timeoutOf({ LLM_TIMEOUT_MS: '5000' }), 5000)
  assert.equal(timeoutOf({ LLM_TIMEOUT_MS: 'abc' }), 30000)
  assert.equal(cliTimeoutOf({ LLM_TIMEOUT_MS: '5000' }), 60000)
  assert.equal(cliTimeoutOf({ LLM_TIMEOUT_MS: '90000' }), 90000)
})

test('LLM_THINKING=off disables thinking, anything else leaves the model default', async () => {
  const off = fake({})
  await anthropicLlm('k', 'm1', off.client, { LLM_THINKING: 'off' }).text({ system: 'S', user: 'U' })
  assert.deepEqual((off.calls[0] as { thinking?: unknown }).thinking, { type: 'disabled' })
  const on = fake({})
  await anthropicLlm('k', 'm1', on.client, { LLM_THINKING: 'on' }).text({ system: 'S', user: 'U' })
  assert.equal('thinking' in (on.calls[0] as object), false)
})
