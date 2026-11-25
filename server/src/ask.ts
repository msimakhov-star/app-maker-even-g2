// Run-time AI for the ask_ai action ("quiz me", "summarise").
// STUB: canned answers until ANTHROPIC_API_KEY is wired up.

const CANNED = [
  'What is the unit of electrical resistance?',
  'State the equation linking force, mass and acceleration.',
  'What does the gradient of a velocity-time graph give?',
]
let i = 0

export async function askAi(prompt: string): Promise<string> {
  if (/answer/i.test(prompt)) return '(stub) The answer appears here once Claude is connected.'
  return CANNED[i++ % CANNED.length]!
}
