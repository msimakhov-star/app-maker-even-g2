# Plan 007: Each screen of the glasses host owns its view and its input

> **Executor instructions**: Follow this plan stage by stage. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report: do not improvise. You may be told to run only some stages: run
> exactly those, in order, and stop.
>
> **Drift check (run first)**: `git diff --stat 76b2907..HEAD -- runtime/src runtime/test runtime/scripts`
> The plan was written against commit `76b2907` (branch `8-saved-apps`). If
> `runtime/src/main.ts` changed since then, compare the "Current state" facts
> against the live code before proceeding. On a mismatch, STOP.

## Status

- **Priority**: P1 (decided by the owner on 25 Nov: do it now, not after the deadline)
- **Effort**: L, in five stages
- **Risk**: MED to HIGH. It rewrites the one file that has no unit tests. Stage 0 exists to lower that risk.
- **Depends on**: branch `8-saved-apps` (pull request #27). This work is stacked on it.
- **Category**: tech-debt, bug
- **Planned at**: commit `76b2907`, 2026-11-25

## Why this matters

`runtime/src/main.ts` is the host of a smart-glasses app. It is 768 lines and does eight jobs: saved-app storage, host pages, the draw queue, a mode state machine, voice recording, the "ask the server, then show something" flow, the countdown clock and input dispatch. Every screen is handled in four separate places (the `Mode` union, `redraw`, the checks before the event switch, the switch itself), and `mode` is assigned in more than twenty places, some inside `finally` blocks and closures. Every feature edits this file, so two people working in parallel collide in it, and none of it can be unit-tested because the file awaits the SDK bridge at import time.

After this plan each screen is one small file that knows how to draw itself and what each input does, a stack decides which screen is on the glasses, and `main.ts` only wires things together. A new feature becomes one new file. Four known bugs that come from the scattered structure are then fixed in the last stage, with tests.

**This is a restructure. Stages 0 to C must not change what the wearer sees or what any input does.** Only stage D changes behaviour, and only in the four listed ways.

## Current state

Read `runtime/src/main.ts` in full before starting (768 lines at `76b2907`). The facts you need:

Files and their roles:
- `runtime/src/main.ts`: everything described above.
- `runtime/src/engine.ts`: the pure interpreter of an app spec. Exports `Session`, `Io`, `newSession`, `runActions`, `tickCountdown`. Tested in `runtime/test/engine*.test.ts`.
- `runtime/src/render.ts`: turns a page plus state into SDK containers. Exports `renderPage`, `textOnlyChanges`, `isPlaceholder`, `effectiveHostMenu`, `RenderedPage`. It imports SDK classes and is still tested in Node (`runtime/test/render.test.ts`), so importing the SDK package in a test is fine.
- `runtime/src/voice.ts`: pure recorder (`Recording`, `rms`, `StopReason`, `MIN_SECONDS`). Tested.
- `runtime/src/store.ts`: pure saved-app list operations (`addApp`, `touch`, `removeApp`, `replaceSpec`, `byRecent`, `loadApps`, `saveApps`, `migrateState`, `uniqueName`, `SavedApp`, `KeyValue`). Tested.
- `runtime/src/api.ts`: the server client (`generate`, `stt`, `ask`, `call`, `SERVER`, `GenerateOutcome`). **Do not edit it: another open pull request changes it.**
- `runtime/src/phone.ts`: `setStatus(text, error?)` and `setDetail(value)`. It reads `document.getElementById` at import time, so a module that imports it cannot be loaded in a Node test.
- `runtime/scripts/sim-check.ts`, `console.ts`, `png.ts`: the simulator harness for app specs. It drives a harness page, NOT `main.ts`, so it does not check any host flow.

The modes in `main.ts` today (`type Mode`, around line 185): `home`, `apps` (the example list), `mine` (saved apps), `busy`, `notice`, `question`, `app`, `recording`, `confirm`.

**The behaviour table. This is the contract for stages 0 to C: every row must still hold.**

| Screen | Input | What happens today |
|---|---|---|
| home | tap | saved apps exist: the "MY APPS" list, most recent first, with a last row "Example apps". None saved: the "EXAMPLE APPS" list |
| home | long press | create by voice: record while held, release sends |
| home | double tap | `bridge.shutDownPageContainer(1)` (the system exit dialog) |
| mine | tap on row i | open saved app i with its saved state. The last row opens the example list |
| examples | tap on row i | ask the server for `DEMO_REQUESTS[i]`, opened as an unsaved app |
| busy | double tap | home. Other gestures do nothing |
| notice | tap | its `onTap` if it has one, else home |
| notice | double tap | its `onBack` if it has one, else home |
| question | tap on option i | ask the server again with that answer |
| question | double tap | back to the app when the question came from "Change by voice", else home |
| app | tap, swipe up, swipe down | the page's `on[gesture]` actions |
| app | tap on a list row | that list's `onSelect` with `{index, item}`. The "(empty)" placeholder row does nothing. For a list bound to state, `item` is the stored text without its tick prefix |
| app | menu pick | the page's own menu item, or after those the host's items: "Keep this app" and "Change by voice" for an unsaved app, "Change by voice" and "Delete app" for a saved one |
| app | double tap | save the app's state (if saved), then home |
| app | long press | ignored (the system owns it there) |
| confirm | tap | yes |
| confirm | swipe or double tap | no |
| recording | long press release | ends the recording, only in hold-to-talk mode |
| recording | tap | ends the recording |
| recording | double tap | cancels |
| recording | audio frame | fed to the recorder. The cue to speak is drawn when the first frame arrives |
| any | a list tap within 400 ms after a long press release | ignored |
| any | SYSTEM_EXIT or ABNORMAL_EXIT | cleanup: save the open app's state, unsubscribe |

Other behaviour to keep exactly:
- An app made by voice is saved before it opens. An example is not saved until "Keep this app".
- After "Keep this app" the same app object gains its `savedId`. Flows that return to the app (confirm, listen, a failed change) must return to that same object, or the Keep is lost. Today `backToApp(app)` does this.
- A saved app's state is written after an action sequence, after a countdown's `then`, and on leaving the app. Never on every tick.
- The countdown measures real elapsed time (`performance.now()`), carries the remainder, and does not tick while an action sequence is running.
- Status lines written with `setStatus` are read by people and by scripts. Keep their wording.
- Dev hooks: `import.meta.env.VITE_FAKE_HEARD` makes every voice prompt return that text without the microphone. `import.meta.env.VITE_VOICE_ACCEPT_SILENCE` skips the "no speech" check.

Conventions to match:
- TypeScript strict. Small pure functions where possible. Comments explain why, not what. No em dashes or en dashes anywhere.
- Tests: `node:test` with `node:assert/strict`, files in `runtime/test/*.test.ts` (flat, the script's glob is `test/*.test.ts`). Pattern: `runtime/test/store.test.ts`.
- Commit messages: a plain sentence. No `Co-Authored-By` line.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Install | `npm install` | exit 0 |
| Typecheck and all tests | `npm run check` | exit 0, every workspace reports `fail 0` |
| Runtime tests only | `npm test -w runtime` | all pass |
| Bundle the glasses app | `npm run build -w runtime` | exit 0 |
| Spec harness in the simulator | `npm run sim:check -w runtime` | exit 0 (opens a simulator window, needs a GUI) |
| Host flows in the simulator | `npm run host:check -w runtime` | exit 0 (created in stage 0) |

## Scope

**In scope**:
- `runtime/src/main.ts`
- `runtime/src/engine.ts` (stage A: add pure helpers only)
- `runtime/src/voice.ts` (stage C: add one pure function)
- new files under `runtime/src/host/` and `runtime/src/screens/`
- new files `runtime/test/*.test.ts`
- `runtime/scripts/host-check.ts` (new), `runtime/package.json` (one script line)
- `CLAUDE.md` (the folder table and one line on `host:check`, stage C)

**Out of scope** (do NOT touch):
- `runtime/src/api.ts`: pull request #29 changes it.
- `runtime/src/render.ts`, `runtime/src/store.ts`: they are already pure and tested. Use them as they are.
- `shared/` and `server/`.
- Any wording the wearer sees, any status line, any timing constant.
- The simulator harness files `runtime/scripts/sim-check.ts`, `console.ts`, `png.ts` (import from them, do not change them).

## Git workflow

- Branch: `plan-007-host-screens`, created from `origin/8-saved-apps`.
- One commit per stage, named `Host stage 0: ...`, `Host stage A: ...` and so on.
- Push after every commit: `git push -u origin plan-007-host-screens`. Do NOT open a pull request.

## Steps

### Stage 0: A check of the real host flows, written against the code as it is

The spec harness does not load `main.ts`. Before moving anything, add a script that drives the real app in the simulator, so stages A to C can prove they changed nothing.

Create `runtime/scripts/host-check.ts`, modelled on `runtime/scripts/sim-check.ts` (same way of starting and stopping processes, same helpers from `console.ts` and `png.ts`, ports that do not clash: vite 5181, simulator automation 9897, server 8797). It must:
1. Start the server from `server/` with env `PORT=8797`, no LLM provider (so `/generate` uses the keyword stub and answers at once) and `STT_FAKE_TEXT` unset.
2. Start vite for the runtime with env `VITE_SERVER_URL=http://localhost:8797` and `VITE_FAKE_HEARD="Count my push-ups"`, on the normal `index.html` (the real `main.ts`).
3. Start the simulator with `--automation-port 9897`, wait for the console line `app ready`.
4. Drive this sequence through `POST /api/input`, and after each step assert on the simulator console (`GET /api/console`, the `[status] ...` lines that `setStatus` logs) and on lit pixels in `GET /api/screenshot/glasses`:
   - `click` on home: no error, screen lit (the example list, since nothing is saved in a fresh simulator).
   - `click`: a status line starting `Asking ` then one starting `Running "` appear.
   - `click`: no error (a tap inside the app).
   - `double_click`: back on home. Assert by a second `click` showing the example list again and then `double_click`.
   - `long_press` then `long_press_release` on home: with the fake-heard hook this creates an app. Assert status lines `Asking ` and `Running "`.
   - `double_click`, then `click`: the home tap now opens "MY APPS" (one saved app). `click` opens it: a status line `Running "`.
   - `double_click` to finish.
   - At no point may the console contain an entry of level `error` that is not one of the expected `[status]` lines.
5. Exit 0 on success, 1 with a clear message on the first failed assertion, and always stop its child processes.

Add to `runtime/package.json` scripts: `"host:check": "tsx scripts/host-check.ts"`.

If a storage of saved apps survives between runs and breaks the "nothing is saved" assumption, make the script robust: decide which list it is on from the console or the screenshot instead of assuming, and say so in a comment.

**Verify**: `npm run host:check -w runtime` exits 0 on this unmodified `main.ts`. Run it twice: it must pass both times. `npm run check` exits 0.

### Stage A: Pure logic leaves the host for the engine

In `runtime/src/engine.ts` add, with tests in `runtime/test/engine-host.test.ts`:
1. `export const currentPage = (s: Session): Page => s.spec.pages[s.page]!` and use it for the four `session.spec.pages[session.page]!` reads in `main.ts`.
2. `export function selectItem(s: Session, containerName: string, index: number, drawnName?: string): { actions: Action[]; extra: { index: number; item: string } } | null`. It holds the logic now in the `app` case of `onEvent` (find the list container by id, return null when it has no `onSelect` or shows its placeholder, read the item from state for a bound list with the tick prefix removed, else use the drawn name or the fixed item). `main.ts` calls it.
3. `export class CountdownClock` with an injected `now`: `elapsed(page: Page | null, running: boolean): number`. It holds the `tracked`, `lastTick`, `carryMs` accounting from the `setInterval` in `main.ts`: returns 0 while not running or when the page changed (and resets its baseline), otherwise the whole seconds elapsed since the last call, carrying the remainder. `main.ts` uses it.

Tests: `selectItem` for a fixed list, a bound list with a ticked item, the placeholder, a list without `onSelect`, an unknown container. `CountdownClock`: nothing for the first call, 1 after 1000 ms, carries 1500 ms into the next call, resets when the page changes, resets when not running.

**Verify**: `npm run check` exits 0 and `npm run host:check -w runtime` exits 0.

### Stage B: Drawing and input get their own modules

Create `runtime/src/host/display.ts`:
```ts
export interface View { page: Page; state?: Record<string, StateValue>; hostMenu?: string[] }
/** The three bridge calls drawing needs, so a test can fake them. */
export interface DrawBridge { createStartUpPageContainer(...): Promise<...>; rebuildPageContainer(...): Promise<boolean>; textContainerUpgrade(...): Promise<boolean> }
export function createDisplay(bridge: DrawBridge, report: (text: string) => void): { show(view: View): Promise<unknown> }
```
Move `created`, `drawing`, `last` and the body of `draw` into it unchanged. `main.ts` keeps a `draw` that calls `display.show`.

Create `runtime/src/host/input.ts`, pure apart from the SDK enum import:
```ts
export type Input =
  | { kind: 'tap'; list?: { container: string; index: number; name?: string } }
  | { kind: 'double' } | { kind: 'swipe_up' } | { kind: 'swipe_down' }
  | { kind: 'long_press' } | { kind: 'long_release' }
  | { kind: 'menu'; id: number }
  | { kind: 'audio'; pcm: Uint8Array }
  | { kind: 'exit' }
export class InputReader { constructor(now?: () => number); read(event: EvenHubEvent): Input | null }
```
`InputReader` absorbs `typeOf`, `GESTURE_OF`, the PCM normalisation, and the 400 ms guard after a long press release (it remembers the release time and returns null for a list tap inside the window). `onEvent` in `main.ts` becomes: `const input = reader.read(event); if (!input) return;` followed by the existing logic rewritten against `Input`, in the same order of checks as today.

Tests in `runtime/test/input.test.ts`: a tap with no `eventType` (CLICK is 0 and is dropped on the wire), a list tap carrying index and name, double tap, both swipes, long press and release, a menu pick, an audio frame given as a plain number array, exit events, and the guard (a list tap 100 ms after a release is dropped, one 500 ms after is kept, a text tap inside the window is kept).

**Verify**: `npm run check` exits 0 and `npm run host:check -w runtime` exits 0.

### Stage C: One file per screen, and a stack decides what is on the glasses

Create `runtime/src/host/screen.ts`:
```ts
export interface Screen {
  view(): View
  on(input: Input): void
  /** Became the top of the stack. */
  enter?(): void
  /** No longer the top: covered by another screen, or removed. */
  leave?(): void
}
export class Nav {
  constructor(show: (view: View) => void)
  get top(): Screen
  reset(s: Screen): void     // the stack becomes just this screen (go home)
  push(s: Screen): void      // cover the top (confirm, recording, a notice over an app)
  pop(): void                // back to the one below
  replace(s: Screen): void   // swap the top
  isTop(s: Screen): boolean
  redraw(): void             // show(top.view())
}
```
Every stack change calls `leave` on the old top, `enter` on the new top, then `redraw`. A screen that draws nothing of its own does not exist: every screen has a `view`.

Create `runtime/src/host/context.ts` with one `Host` interface that carries what screens need, so no screen imports the bridge, `phone.ts` or `api.ts` directly and every screen can be tested with a fake:
```ts
export interface Host {
  nav: Nav
  api: { generate: typeof generate; stt: typeof stt; ask: typeof ask; call: typeof call }
  mic: { start(): Promise<unknown>; stop(): Promise<unknown> }
  exitDialog(): void
  apps: AppsStore            // the in-memory saved list plus persist, see below
  status(text: string, error?: boolean): void
  detail(value: unknown): void
  now(): number
  random(): number
  fakeHeard?: string
  acceptSilence: boolean
  home(): Screen
}
```
Create `runtime/src/host/apps.ts`: an `AppsStore` class that owns the `apps` array and the `writing` promise chain now at the top of `main.ts`, with methods for what the host does today (`list()`, `keep(spec, state?)`, `saveState(id, state)`, `remove(id)`, `replace(...)`, `find(id)`), each built on the pure functions in `store.ts`.

Create the screens in `runtime/src/screens/`, each exporting a factory `(host: Host, ...) => Screen`:
- `home.ts`, `examples.ts`, `mine.ts`
- `message.ts`: the busy screen and the notice (with optional `onTap` and `onBack`)
- `question.ts`
- `app.ts`: the app screen. It owns its session, its `savedId`, the host menu, the action runner, the `CountdownClock` and its interval (started in `enter`, cleared in `leave`), and saving state on leave.
- `confirm.ts`: pushed over the app, popped with the answer.
- `recording.ts`: pushed while recording. It owns the `Recording`, the 250 ms check timer and the microphone start and stop.

Create `runtime/src/host/hear.ts`: `hear(host, prompt, { holdToTalk }): Promise<{ ok: true; text: string } | { ok: false; miss: 'silent' | 'short' | 'cancelled' }>`. It replaces the `hear` function and the `lastMiss` global. Move the miss classification (the nested ternary) into `runtime/src/voice.ts` as a pure, tested function `verdict(rec, why, acceptSilence)`.

Create `runtime/src/host/requests.ts`: `openRequest`, `handleOutcome`, `applyChange`, `createByVoice`, `changeByVoice`, rewritten against `Host` and `Nav`.

`runtime/src/main.ts` then only: awaits the bridge, builds the key-value storage, the `AppsStore`, the display, the `Host`, the `Nav`, subscribes `reader.read(event)` to `nav.top.on(input)`, handles `exit`, and draws home. Target: under 120 lines.

The default for a double tap ("go home") lives in one helper that screens call, not in `main.ts`.

Tests in `runtime/test/screens.test.ts`, with a fake `Host` (a real `Nav` with a recording `show`, fake api functions, a fake mic): one test per row of the behaviour table that does not need the microphone, at least these: home tap with and without saved apps, home double tap calls `exitDialog`, mine opens a saved app and its last row opens examples, examples tap asks the server and opens an unsaved app, notice tap and double tap with and without handlers, question tap passes the answer, app tap runs `on.tap`, app list tap runs `onSelect` with index and item, app menu pick beyond the page's own items runs the host item, "Keep this app" then confirm returns to the same app object with its `savedId`, app double tap saves state and goes home, confirm tap is yes and swipe is no.

Update `CLAUDE.md`: the folder table gains `runtime/src/host/` and `runtime/src/screens/` with one line each, and the "Run it" block gains `npm run host:check -w runtime`.

**Verify**: `npm run check` exits 0, `npm run build -w runtime` exits 0, `npm run host:check -w runtime` exits 0, `wc -l runtime/src/main.ts` is under 120, and `grep -c "mode = " runtime/src/main.ts` is 0.

### Stage D: The four bugs the old structure caused

Each with a test in `runtime/test/screens.test.ts` or `runtime/test/display.test.ts` that fails before the fix.

1. **A late reply must not take over the screen.** In `requests.ts`, every awaited server call remembers the busy screen it pushed and applies its result only if `host.nav.isTop(thatScreen)`. Same for `hear` (the "Working out what you said..." screen) and for `listen` inside an app. Test: start a request, double tap to go home, resolve the fake `generate`: the top screen is still home and no app was saved.
2. **One failed draw must not freeze the display.** In `display.ts` the chain becomes `drawing = drawing.then(work).catch(report)`, a `false` from `rebuildPageContainer` is reported, and after any failure `last` is cleared so the next draw is a full rebuild. Test with a fake bridge whose first `rebuildPageContainer` rejects: the second `show` still reaches the bridge.
3. **A second tap during a slow action must not start the actions again.** The app screen ignores gestures and menu picks while an action sequence that is waiting on `ask`, `call`, `listen` or `confirm` is still running. Test with a fake `ask` that has not resolved: two taps run the action list once.
4. **An exit during a recording must stop the microphone.** On `exit`, `main.ts` calls `leave` on every screen in the stack (top first), so the recording screen stops the microphone and the app screen clears its interval and saves. Test: push a recording screen, send `exit`, the fake mic's `stop` was called.

**Verify**: `npm run check` exits 0 with the four new tests, and `npm run host:check -w runtime` exits 0.

## Test plan

- Stage 0: the `host:check` script, which is itself the characterization test for stages A to C.
- Stage A: `runtime/test/engine-host.test.ts`, about 10 tests.
- Stage B: `runtime/test/input.test.ts`, about 12 tests.
- Stage C: `runtime/test/screens.test.ts`, about 15 tests, one per behaviour-table row listed above.
- Stage D: 4 tests, one per bug.
- The runtime workspace reports 60 passing tests before this plan. It must report at least 95 after stage D.

## Done criteria

ALL must hold for the stages you were asked to run:

- [ ] `npm run check` exits 0, every workspace reports `fail 0`
- [ ] `npm run build -w runtime` exits 0
- [ ] `npm run host:check -w runtime` exits 0, twice in a row
- [ ] After stage C: `wc -l runtime/src/main.ts` under 120, and `grep -c "mode = " runtime/src/main.ts` prints 0
- [ ] `git diff --stat origin/8-saved-apps...HEAD` lists only files named in "In scope"
- [ ] `git diff origin/8-saved-apps...HEAD -- runtime/src/api.ts runtime/src/render.ts runtime/src/store.ts` is empty

## STOP conditions

Stop and report back (do not improvise) if:

- `npm run host:check -w runtime` cannot be made to pass on the unmodified code in stage 0 after two honest attempts. Report exactly which step fails and what the console shows. Do not start stage A.
- After a stage, `host:check` fails and you cannot find the cause within two fix attempts. Report, and leave the branch at the last passing commit.
- Keeping a row of the behaviour table would need a change to `api.ts`, `render.ts`, `store.ts`, `shared/` or `server/`.
- You find a behaviour in `main.ts` that the behaviour table does not list and you are unsure whether to keep it. Keep it, and list it in your report.
- The simulator will not start (no GUI). Report it: stages A to C must not be done without the check.

## Maintenance notes

- A new screen is a new file in `runtime/src/screens/` plus the one place that pushes it. If a change needs edits in several screens, the `Host` interface is probably missing something.
- `host:check` needs a visible simulator window. In the simulator, page timers slow down and stop when the window is covered, so the script only asserts on input-driven steps, never on a countdown.
- Reviewer: read `runtime/src/screens/app.ts` first. It carries the most logic. Then compare every row of the behaviour table with the screen tests.
- Deferred on purpose: one error type and timeouts in `api.ts` (pull request #29 owns that file), and the page character budget in `render.ts`.
