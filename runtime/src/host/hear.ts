// Records one utterance and turns it into words. The screen it leaves on top of the stack (the
// recording, or "Working out what you said...") is handed back, so the caller replaces it with
// the next thing without the screen below flashing in between.

import { busyScreen, clip } from '../screens/message.ts'
import { recordingScreen } from '../screens/recording.ts'
import { verdict, type Miss } from '../voice.ts'
import type { Host } from './context.ts'
import type { Screen } from './screen.ts'

// The wording follows the gesture of the flow that recorded: hold and release at home, tap and tap elsewhere.
export const missText = (miss: Miss, holdToTalk: boolean): string => {
  switch (miss) {
    case 'silent':
      return `Didn't hear anything. ${holdToTalk ? 'Hold, speak, then release.' : 'Tap, speak, then tap.'}`
    case 'short':
      return holdToTalk ? 'Too short. Hold while you speak.' : 'Too short. Speak, then tap.'
    case 'cancelled':
      return 'Cancelled.'
  }
}

export const sttNotice = (e: unknown) =>
  [404, 503].includes((e as { status?: number }).status ?? 0)
    ? 'Speech to text is not set up on the server yet.'
    : `Speech to text: ${clip((e as Error).message, 120)}`

/** `screen` is what hear() left on top. With the dev hook (no microphone) nothing was pushed, and it is the screen that was on top. */
export type Heard =
  | { ok: true; text: string; screen: Screen }
  /** `notice` is the finished sentence for this flow's gesture; callers show it and never rebuild it. */
  | { ok: false; notice: string; screen: Screen }
  | { ok: false; error: unknown; screen: Screen }
  /** The wearer left while the words were being worked out. Nothing is on the stack for the caller to handle. */
  | { ok: false; stale: true }

/** `prompt` is the one line that says what to say; the recording screen adds the rest. */
export async function hear(host: Host, prompt: string, opts: { holdToTalk: boolean }): Promise<Heard> {
  if (host.fakeHeard) return { ok: true, text: host.fakeHeard, screen: host.nav.top }

  const rec = recordingScreen(host, prompt, opts.holdToTalk)
  host.nav.push(rec)
  let why
  try {
    await rec.started
    why = await rec.ended
    await rec.stop()
  } catch (error) {
    await rec.stop().catch(() => {})
    return { ok: false, error, screen: rec }
  }

  const bytes = rec.rec.bytes()
  const miss = verdict(rec.rec, why, host.acceptSilence)
  // The loudness figure is there so the speech threshold can be tuned with a real voice.
  const notice = miss ? missText(miss, opts.holdToTalk) : ''
  host.status(`Recorded ${rec.rec.seconds().toFixed(1)}s, ${bytes.length} bytes, peak ${rec.rec.peak} (ended: ${why})${notice ? `. ${notice}` : ''}`)
  if (miss) return { ok: false, notice, screen: rec }

  const working = busyScreen(host, { title: 'Working out what you said', body: [] })
  host.nav.replace(working)
  let text = ''
  let failure: { error: unknown } | undefined
  try {
    text = await host.api.stt(bytes)
  } catch (error) {
    failure = { error }
  }
  // The wearer double-tapped home while the words were being worked out: the reply is too late.
  if (!host.nav.isTop(working)) return { ok: false, stale: true }
  if (failure) return { ok: false, error: failure.error, screen: working }
  if (!text) return { ok: false, notice: missText('silent', opts.holdToTalk), screen: working }
  return { ok: true, text, screen: working }
}
