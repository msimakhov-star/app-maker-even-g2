import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askAi, cleanAnswer, ASK_SYSTEM, MAX_ANSWER_CHARS, NO_PROVIDER_ANSWER } from '../src/ask.ts'
import type { Llm } from '../src/llm.ts'

function fake(answer: string): Llm & { calls: { system: string; user: string; maxTokens?: number }[] } {
  const calls: { system: string; user: string; maxTokens?: number }[] = []
  return {
    name: 'fake',
    calls,
    async text(input) {
      calls.push(input)
      return answer
    },
  }
}

test('the prompt carries the display rules and the user text', async () => {
  const llm = fake('Quel est le passe compose de avoir ?')
  await askAi('quiz me on French verbs', llm)
  const c = llm.calls[0]!
  assert.match(c.system, /576x288/)
  assert.match(c.system, /200 characters/)
  assert.match(c.system, /No emoji, no markdown/)
  assert.match(c.system, /exactly one question/)
  assert.equal(c.user, 'quiz me on French verbs')
  assert.equal(c.system, ASK_SYSTEM)
})

test('the output is capped', async () => {
  const llm = fake('ok')
  await askAi('hi', llm)
  assert.ok(llm.calls[0]!.maxTokens! > 0 && llm.calls[0]!.maxTokens! <= 2048)
})

test('markdown and emoji are stripped', () => {
  assert.equal(cleanAnswer('# Title\n**Bold** and `code` \u{1F600} done \u{1F44D}\u{1F3FD} ❤️'), 'Title Bold and code done')
})

test('whitespace and newlines collapse', () => {
  assert.equal(cleanAnswer('  one\n\n two\t three  '), 'one two three')
})

test('clipped to 200 characters', async () => {
  const a = await askAi('long', fake('word '.repeat(100)))
  assert.ok(a.length <= MAX_ANSWER_CHARS)
  assert.equal(a, 'word '.repeat(40).trim())
})

test('plain accented text is kept', () => {
  assert.equal(cleanAnswer('Je suis allé à Paris'), 'Je suis allé à Paris')
})

test('no provider gives an honest one-line stub', async () => {
  assert.equal(await askAi('anything', null), NO_PROVIDER_ANSWER)
})

test('model errors propagate, and an empty answer is an error', async () => {
  const boom: Llm = { name: 'boom', text: async () => { throw new Error('rate limited') } }
  await assert.rejects(askAi('x', boom), /rate limited/)
  await assert.rejects(askAi('x', fake('  **  ')), /empty/)
})

test('ask passes its deadline to the model, shorter than the glasses wait of 30 s', async () => {
  const llm = fake('ok')
  await askAi('hi', llm)
  const budget = (llm.calls[0] as { budgetMs?: number }).budgetMs!
  assert.ok(budget > 0 && budget < 30_000)
})
