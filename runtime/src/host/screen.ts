// The stack of screens on the glasses. The top one draws and gets the input; covering a screen
// (a confirm over an app) and removing one (going home) are different things, and a screen is told which.

import type { View } from './display.ts'
import type { Input } from './input.ts'

export interface Screen {
  /** What kind of screen this is ('home', 'app', 'busy', ...), for code that has to know what is showing. */
  readonly kind?: string
  view(): View
  on(input: Input): void
  /** Became the top of the stack (shown for the first time, or uncovered). */
  enter?(): void
  /** No longer the top. `removed` is false when another screen only covers it (it may come back),
   * true when it leaves the stack. It is called again with true if a covered screen is removed later. */
  leave?(removed: boolean): void
}

export class Nav {
  private stack: Screen[] = []

  constructor(private readonly show: (view: View) => void) {}

  get top(): Screen {
    const t = this.stack[this.stack.length - 1]
    if (!t) throw new Error('the screen stack is empty')
    return t
  }

  get depth(): number {
    return this.stack.length
  }

  /** The stack becomes just this screen (go home, open an app). */
  reset(s: Screen): void {
    const old = [...this.stack].reverse()
    this.stack = [s]
    for (const o of old) o.leave?.(true)
    s.enter?.()
    this.redraw()
  }

  /** Cover the top (a confirm, a recording, a notice over an app). */
  push(s: Screen): void {
    this.stack[this.stack.length - 1]?.leave?.(false)
    this.stack.push(s)
    s.enter?.()
    this.redraw()
  }

  /** Back to the one below. The last screen is never popped. */
  pop(): void {
    if (this.stack.length < 2) return
    this.stack.pop()!.leave?.(true)
    this.top.enter?.()
    this.redraw()
  }

  /** Removes everything above `s`, so `s` is the top again and is drawn once. Nothing when `s` is not in the stack. */
  popTo(s: Screen): void {
    if (!this.stack.includes(s)) return
    while (this.top !== s) this.stack.pop()!.leave?.(true)
    s.enter?.()
    this.redraw()
  }

  /** Swap the top. */
  replace(s: Screen): void {
    const old = this.stack[this.stack.length - 1]
    this.stack[Math.max(0, this.stack.length - 1)] = s
    old?.leave?.(true)
    s.enter?.()
    this.redraw()
  }

  /** The screen in the stack that `is` accepts, searched from the top. */
  find<T extends Screen>(is: (s: Screen) => s is T): T | undefined {
    for (let i = this.stack.length - 1; i >= 0; i--) if (is(this.stack[i]!)) return this.stack[i] as T
    return undefined
  }

  isTop(s: Screen): boolean {
    return this.stack[this.stack.length - 1] === s
  }

  has(s: Screen): boolean {
    return this.stack.includes(s)
  }

  redraw(): void {
    const t = this.stack[this.stack.length - 1]
    if (t) this.show(t.view())
  }

  /** Tells every screen it is going away, top first (the app is closing). The stack is left as it is. */
  leaveAll(): void {
    for (const s of [...this.stack].reverse()) s.leave?.(true)
  }
}
