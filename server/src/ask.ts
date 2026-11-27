// Run-time AI for the ask_ai action ("quiz me", "summarise").
// One short model call through the same seam as /generate. The answer lands on
// 576x288 monochrome glasses with one fixed font, so the server enforces the
// format itself instead of trusting the model.

import { DEADLINE_MS, pickLlm, type Llm } from './llm.ts'

export const MAX_ANSWER_CHARS = 200
// Thinking tokens count against the cap, so leave room beyond the ~60 tokens of the answer.
const MAX_OUTPUT_TOKENS = 1024

export const NO_PROVIDER_ANSWER = 'AI is not connected on this server'

export const ASK_SYSTEM = [
  'You answer one request for a pair of smart glasses with a 576x288 monochrome display and one fixed font.',
  `Reply in plain text, at most ${MAX_ANSWER_CHARS} characters in total.`,
  'No emoji, no markdown, no bullet points, no headings, no quotes around the answer.',
  'Give one short answer and nothing else: no preamble, no follow-up offer.',
  'If the request asks for a quiz question, give exactly one question and do not include its answer.',
].join('\n')

/** Markdown symbols and emoji/pictographs are dropped: the glasses drop unsupported characters silently, and stray symbols read as noise. */
export function cleanAnswer(raw: string): string {
  const text = raw
    .replace(/[*_`#~>|]/g, '')
    .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|[‍️⃣]|\p{Emoji_Modifier}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= MAX_ANSWER_CHARS) return text
  return text.slice(0, MAX_ANSWER_CHARS).trimEnd()
}

export async function askAi(prompt: string, llm: Llm | null = pickLlm(), budgetMs = DEADLINE_MS.ask): Promise<string> {
  if (!llm) return NO_PROVIDER_ANSWER
  // Model errors are left to throw: the endpoint turns them into a 500 with the message.
  const raw = await llm.text({ system: ASK_SYSTEM, user: prompt, maxTokens: MAX_OUTPUT_TOKENS, budgetMs })
  const answer = cleanAnswer(raw)
  if (!answer) throw new Error('The model returned an empty answer')
  return answer
}
