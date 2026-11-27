// Everything a screen may use from the outside world, in one object. No screen imports the
// bridge, the phone page module or the server client: main.ts builds this and a test builds a fake.
// Only types are imported from api.ts, so this file loads in Node.

import type { ask, call, generate, GenerateOutcome, stt, telegramPair, telegramStatus } from '../api.ts'
import type { Page } from '@appmaker/shared'
import type { CountdownEnd } from '../engine.ts'
import type { AppsStore } from './apps.ts'
import type { Clock } from './animate.ts'
import type { Nav, Screen } from './screen.ts'

export type { GenerateOutcome }

export interface Host {
  nav: Nav
  api: {
    generate: typeof generate
    stt: typeof stt
    ask: typeof ask
    call: typeof call
    telegram: { pair: typeof telegramPair; status: typeof telegramStatus }
  }
  mic: { start(): Promise<unknown>; stop(): Promise<unknown> }
  /** The system exit dialog (root page double tap). */
  exitDialog(): void
  apps: AppsStore
  /** A line for the phone (and the console). `error` marks it red. */
  status(text: string, error?: boolean): void
  detail(value: unknown): void
  /** The phone page's reply box. A no-op where there is no phone page (tests). */
  reply(kind: 'ok' | 'cannot' | 'question' | 'error', text: string, options?: string[]): void
  clearReply(): void
  /** A clock in milliseconds for measuring elapsed time (the countdown, the recorder). Not a date. */
  now(): number
  /** The wall clock in ms since the epoch (Date.now), for time that passes while the app is not on screen. */
  wall(): number
  /** Where countdowns of apps the wearer left would end, by saved id. In memory only: the app
   * cannot run while closed, it just shows the true time when opened again. */
  away: Map<string, CountdownEnd>
  random(): number
  /** The server's address, only for the status line that names it. */
  server: string
  /** Dev hook: every voice prompt returns this text without the microphone. */
  fakeHeard?: string
  /** Dev hook: skip the "no speech" check. */
  acceptSilence: boolean
  /** Timers for screens that wait (the HEARD check, the pairing poll). Tests step a fake by hand. */
  clock: Clock
  /** One awaited in-place text write for an animation frame (Display.update): false when the
   * glasses no longer show `page`, so the frame was dropped. Screens draw everything else via nav. */
  frame(page: Page, id: string, text: string): Promise<boolean>
  /** A fresh home screen each time: its text shows how many apps are saved. */
  home(): Screen
}

/** What a double tap does on almost every screen: back to home. */
export const goHome = (host: Host): void => host.nav.reset(host.home())
