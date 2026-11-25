// Voice capture for the listen action. Real capture (G2 mic, speech-to-text) is issue #7.
// Until then: VITE_FAKE_HEARD lets automated simulator checks say something, and
// otherwise nothing is heard, so the engine skips the rest of the action list.

import { setStatus } from './phone.ts'

export async function listen(_hint: string): Promise<string> {
  const fake = import.meta.env.VITE_FAKE_HEARD as string | undefined
  if (fake) return fake
  setStatus('Voice input arrives with issue #7')
  return ''
}
