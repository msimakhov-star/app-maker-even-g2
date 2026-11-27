// A Host made of fakes, for screen tests: a real Nav that records what it shows, fake server
// calls that tests can hold back, a fake microphone, and an in-memory saved-apps store.
// Not a test file itself (the test glob is test/*.test.ts).

import { EXAMPLES, validateSpec, type AppSpec, type Page } from '@appmaker/shared'
import type { Clock } from '../src/host/animate.ts'
import type { GenerateOutcome, Host } from '../src/host/context.ts'
import type { View } from '../src/host/display.ts'
import { AppsStore } from '../src/host/apps.ts'
import type { Input } from '../src/host/input.ts'
import { Nav } from '../src/host/screen.ts'
import { homeScreen } from '../src/screens/home.ts'
import type { KeyValue } from '../src/store.ts'

export const example = (key: string): AppSpec => {
  const r = validateSpec(EXAMPLES[key])
  if (!r.ok) throw new Error(`example ${key} is invalid`)
  return structuredClone(r.spec) // tests edit specs, and the examples are shared
}

/** A clock that only moves when a test calls advance(): waits end in time order, and the promise
 * callbacks they start have run before advance() returns. */
export class FakeClock implements Clock {
  private time = 0
  private timers: { at: number; end: () => void }[] = []
  now = () => this.time
  wait(ms: number) {
    let end!: () => void
    const done = new Promise<void>(r => (end = r))
    const timer = { at: this.time + ms, end }
    this.timers.push(timer)
    return {
      done,
      cancel: () => {
        this.timers = this.timers.filter(t => t !== timer)
        end()
      },
    }
  }
  async advance(ms: number): Promise<void> {
    const target = this.time + ms
    for (;;) {
      const next = this.timers.filter(t => t.at <= target).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      this.timers = this.timers.filter(t => t !== next)
      this.time = next.at
      next.end()
      await new Promise<void>(r => setImmediate(r))
    }
    this.time = target
  }
}

/** A promise a test settles by hand. */
export function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export interface Fake {
  host: Host
  views: View[]
  /** Every animation frame written (Host.frame). Set `frameResult.ok` to false to make frames drop. */
  frames: { page: Page; id: string; text: string }[]
  frameResult: { ok: boolean }
  statuses: string[]
  micLog: string[]
  exits: { count: number }
  generateCalls: Array<{ request: string; current?: AppSpec; answer?: string }>
  askCalls: string[]
  callCalls: Array<{ connector: string; args: Record<string, string> }>
  /** What the host told the phone page's reply box, in order ('clear' is clearReply). */
  replies: Array<{ kind: string; text: string; options?: string[] }>
  /** What generate() answers; a test can replace it. */
  generate: { answer: (request: string) => Promise<GenerateOutcome> }
  stt: { answer: (pcm: Uint8Array) => Promise<string> }
  ask: { answer: (prompt: string) => Promise<string> }
  /** What call() answers; a test can replace it (a Telegram "not paired", say). */
  call: { answer: (connector: string, args: Record<string, string>) => Promise<{ ok: boolean; text: string; code?: string }> }
  /** The Telegram pairing endpoints; a test can replace them. */
  telegram: { pair: () => Promise<{ code: string; botUsername: string }>; status: () => Promise<{ paired: boolean }> }
  telegramCalls: string[]
  /** The fake wall clock (ms); a test moves it to let time pass while an app is away. */
  wall: { ms: number }
  /** The ids of the containers of the screen on top. */
  topIds(): string[]
  /** The text of the first text container of the screen on top. */
  topText(): string
  send(input: Input): void
  /** Lets pending promise callbacks run. */
  settle(): Promise<void>
  /** The clock the screens wait on: advance() it to let their timers fire. */
  clock: FakeClock
  /** Leaves every screen, which cancels the timers they started. */
  done(): void
}

export function fakeHost(opts: { fakeHeard?: string; saved?: AppSpec[] } = {}): Fake {
  const views: View[] = []
  const statuses: string[] = []
  const micLog: string[] = []
  const exits = { count: 0 }
  const generateCalls: Fake['generateCalls'] = []
  const askCalls: string[] = []
  const callCalls: Fake['callCalls'] = []
  const replies: Fake['replies'] = []
  const data: Record<string, string> = {}
  const kv: KeyValue = { get: async k => data[k] ?? '', set: async (k, v) => void (data[k] = v) }
  let clock = 0
  const wall = { ms: 1_700_000_000_000 }
  const apps = new AppsStore(kv, [], (text, error) => statuses.push(error ? `ERROR ${text}` : text), () => (clock += 10))
  for (const spec of opts.saved ?? []) apps.keep(spec)

  const fake = {
    generate: { answer: async (): Promise<GenerateOutcome> => ({ kind: 'spec', spec: example('push-ups') }) },
    stt: { answer: async () => 'Count my push-ups' },
    ask: { answer: async () => 'an answer' },
    call: { answer: async () => ({ ok: true, text: 'sent' }) },
    telegram: { pair: async () => ({ code: 'ABC234', botUsername: 'TestBot' }), status: async () => ({ paired: false }) },
  } as Pick<Fake, 'generate' | 'stt' | 'ask' | 'call' | 'telegram'>
  const telegramCalls: string[] = []

  const fakeClock = new FakeClock()
  const frames: { page: Page; id: string; text: string }[] = []
  const frameResult = { ok: true }
  const nav = new Nav(v => void views.push(v))
  const host: Host = {
    nav,
    api: {
      generate: (request, current, answer) => {
        generateCalls.push({ request, current, answer })
        return fake.generate.answer(request)
      },
      stt: pcm => fake.stt.answer(pcm),
      ask: prompt => {
        askCalls.push(prompt)
        return fake.ask.answer(prompt)
      },
      call: async (connector, args) => {
        callCalls.push({ connector, args })
        return fake.call.answer(connector, args)
      },
      telegram: {
        pair: () => (telegramCalls.push('pair'), fake.telegram.pair()),
        status: () => (telegramCalls.push('status'), fake.telegram.status()),
      },
    },
    mic: {
      start: async () => void micLog.push('start'),
      stop: async () => void micLog.push('stop'),
    },
    exitDialog: () => void exits.count++,
    apps,
    status: (text, error) => void statuses.push(error ? `ERROR ${text}` : text),
    detail: () => {},
    reply: (kind, text, options) => void replies.push({ kind, text, options }),
    clearReply: () => void replies.push({ kind: 'clear', text: '' }),
    now: () => (clock += 1),
    wall: () => wall.ms,
    away: new Map(),
    random: () => 0.5,
    server: 'fake-server',
    fakeHeard: opts.fakeHeard,
    acceptSilence: true,
    clock: fakeClock,
    frame: async (page, id, text) => {
      frames.push({ page, id, text })
      return frameResult.ok
    },
    home: () => homeScreen(host),
  }
  nav.reset(host.home())

  const topView = () => nav.top.view()
  return {
    ...fake,
    host,
    views,
    frames,
    frameResult,
    statuses,
    micLog,
    exits,
    generateCalls,
    askCalls,
    callCalls,
    replies,
    telegramCalls,
    wall,
    clock: fakeClock,
    topIds: () => topView().page.containers.map(c => c.id),
    // Every text container in order, one per line: a card splits a screen into title, body and gestures.
    topText: () =>
      topView()
        .page.containers.flatMap(c => (c.type === 'text' ? [c.text] : []))
        .join('\n'),
    send: input => nav.top.on(input),
    settle: () => new Promise<void>(r => setImmediate(r)),
    done: () => nav.leaveAll(),
  }
}

export const tap = (index?: number, container = 'list', name?: string): Input => (index === undefined ? { kind: 'tap' } : { kind: 'tap', list: { container, index, name } })
