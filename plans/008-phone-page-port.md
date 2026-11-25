# Plan 008: The phone page works on the restructured host

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in the "STOP conditions" section occurs, stop and report: do not
> improvise.
>
> **Drift check (run first)**: `git diff --stat c4c03c6..origin/plan-007-host-screens -- runtime/src` and
> `git diff --stat 76b2907..origin/8-saved-apps -- runtime/src/main.ts`. Both
> should print nothing. If either prints changes, read them before starting.

## Status

- **Priority**: P1
- **Effort**: S to M
- **Risk**: LOW to MED
- **Depends on**: plan 007 (branch `plan-007-host-screens`, pull request #45) and the phone page (branch `12-phone-page`, pull request #44)
- **Category**: tech-debt
- **Planned at**: `plan-007-host-screens` at `c4c03c6` and `12-phone-page` as of 2026-11-25 14:16 UTC

## Why this matters

Two pieces of work were written at the same time against the same file. Pull request #44 turns the debug status page into a real phone page (saved apps with open, rename and delete, a plain-language summary of the open app, and a text box to change it). It hooks into the old `runtime/src/main.ts` by reading and assigning the `mode` variable directly. Pull request #45 replaced that variable with a stack of screens, so #44 cannot merge on top of it. This plan carries the phone page over: every file of #44 is taken as it is, except its 67 lines of hooks in `main.ts`, which are rewritten as one small module against the new structure.

## Current state

**From #44, taken unchanged** (`git checkout origin/12-phone-page -- <path>`):
- `runtime/index.html`, `runtime/src/phone.ts`, `runtime/src/describe.ts`, `runtime/src/rename.ts`
- `runtime/test/describe.test.ts`, `runtime/test/rename.test.ts`
- `docs/pr-screenshots/12/` (seven PNG files)

`runtime/src/phone.ts` on that branch exports, besides `setStatus` and `setDetail`:
```ts
export interface PhoneHost {
  rename(id: string, name: string): string | null   // an error text, or null when renamed
  remove(id: string): void
  open(id: string): void
  change(text: string): Promise<void>
  answer(option: string): Promise<void>
}
export interface PhoneView {
  apps: { id: string; name: string; open: boolean }[]
  app: { spec: AppSpec } | null
  canChange: boolean      // false while the glasses are busy (recording, building, confirming)
  working: boolean
}
export type ReplyKind = 'ok' | 'cannot' | 'question' | 'error'
export function setReply(kind: ReplyKind, text: string, options?: string[]): void
export const clearReply: () => void
export function publish(next: PhoneView): void
export function attachPhone(h: PhoneHost): void
```
Read the file to confirm the exact shapes before using them.

**The hooks in #44's `main.ts` that must be rewritten.** See them with
`git diff origin/8-saved-apps...origin/12-phone-page -- runtime/src/main.ts`. In words:
1. `publishToPhone()` runs on every redraw. It works out which app the phone shows (`phoneApp`): the app on the glasses, kept while a notice, a question or "Changing..." about that app is showing, and dropped on home and on the two lists. It then calls `publish({ apps, app, canChange, working })`, where `canChange` is true when there is a phone app and the glasses show the app, a notice or a question, and `working` is true while the busy screen shows.
2. `setReply('ok', 'Changed. The glasses show "<name>".')` after a successful change (two places in `applyChange`), `setReply('cannot', "Can't change that: <reason>")` when a change is refused, `setReply('question', question, options)` when a question comes back, `setReply('error', 'Could not change the app: <why>')` when a change fails, and `clearReply()` once at the start of a request. Read the diff for the exact conditions: some of these fire only when the request is a change to an app.
3. `attachPhone({ rename, remove, open, change, answer })`:
   - `rename(id, name)`: uses `renameApp(apps, id, name)` from `rename.ts`. Returns `'Type a name first.'` when that returns nothing. Otherwise stores the list, updates the open app's spec if it is the renamed one, writes the status `Renamed to "<name>"`, refreshes the My apps list on the glasses if it is showing, returns null.
   - `remove(id)`: removes the app, status `Deleted "<name>"`. If the removed app is the phone app, the glasses go home. Refreshes the My apps list if it is showing.
   - `open(id)`: allowed when the glasses show an app (its state is saved first), home or one of the two lists. Ignored otherwise. Opens the saved app.
   - `change(text)`: when there is a phone app, the same path as "Change by voice": a request with that app as the one to change.
   - `answer(option)`: when the glasses show a question, answers it with that option.

**The new structure, from plan 007** (branch `plan-007-host-screens`). Read these files first:
- `runtime/src/host/screen.ts`: `Screen` (`view`, `on`, `enter`, `leave(removed)`) and `Nav` (`top`, `reset`, `push`, `pop`, `popTo`, `replace`, `isTop`, `redraw`, `leaveAll`).
- `runtime/src/host/context.ts`: the `Host` interface every screen receives, and `goHome(host)`.
- `runtime/src/host/apps.ts`: `AppsStore`, the saved list.
- `runtime/src/host/requests.ts`: `openRequest`, `handleOutcome`, `applyChange`, `createByVoice`, `changeByVoice`.
- `runtime/src/screens/app.ts` (`AppScreen` with `session`, `savedId`, `retire`), `mine.ts`, `question.ts`, `message.ts`.
- `runtime/src/main.ts`: 91 lines of wiring. It is the only file that may import `phone.ts`.
- `runtime/test/fake-host.ts` and `runtime/test/screens.test.ts`: how screens are tested with a fake `Host`.

Conventions: TypeScript strict, small functions, comments explain why. No em dashes or en dashes. No screen and no module under `runtime/src/host/` or `runtime/src/screens/` may import `phone.ts`, `api.ts` or the bridge: they receive what they need through `Host`.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Typecheck and all tests | `npm run check` | exit 0, `fail 0` everywhere |
| Bundle | `npm run build -w runtime` | exit 0 |
| Host flows in the simulator | `npm run host:check -w runtime` | exit 0 |

## Scope

**In scope**:
- the files taken from `origin/12-phone-page`, listed above (do not edit them, except `phone.ts` only if a type must be exported)
- `runtime/src/host/phone-link.ts` (new), `runtime/test/phone-link.test.ts` (new)
- `runtime/src/host/context.ts`, `runtime/src/host/screen.ts`, `runtime/src/host/apps.ts`, `runtime/src/host/requests.ts`, `runtime/src/screens/question.ts`, `runtime/src/screens/mine.ts`, `runtime/src/main.ts`, `runtime/test/fake-host.ts`: small additions only
- `runtime/scripts/host-check.ts`: only if the phone page breaks a selector it relies on

**Out of scope**: `runtime/src/api.ts`, `render.ts`, `store.ts`, `engine.ts`, `voice.ts`, `shared/`, `server/`, and the look or wording of the phone page.

## Git workflow

- Branch `12-phone-page-on-screens`, created from `origin/plan-007-host-screens`.
- First commit: the files taken unchanged from `origin/12-phone-page`. Second commit: the port. Plain-sentence messages, no `Co-Authored-By` line.
- Push after each commit. Do NOT open a pull request.

## Steps

### Step 1: Take the phone page files

```
git checkout origin/12-phone-page -- runtime/index.html runtime/src/phone.ts runtime/src/describe.ts runtime/src/rename.ts runtime/test/describe.test.ts runtime/test/rename.test.ts docs/pr-screenshots/12
```
`main.ts` still imports only `setStatus` and `setDetail`, which `phone.ts` still exports.

**Verify**: `npm run check` exits 0 and `npm run build -w runtime` exits 0. Commit and push.

### Step 2: The host tells the phone what happened

Add to `Host` in `runtime/src/host/context.ts`:
```ts
/** The phone page's reply box. A no-op where there is no phone page (tests). */
reply(kind: 'ok' | 'cannot' | 'question' | 'error', text: string, options?: string[]): void
clearReply(): void
```
In `runtime/src/host/requests.ts`, call them at the same points and under the same conditions as #44's `setReply` and `clearReply` calls (see the diff). `main.ts` passes `setReply` and `clearReply` from `phone.ts`. `runtime/test/fake-host.ts` records the calls.

**Verify**: `npm run check` exits 0.

### Step 3: `runtime/src/host/phone-link.ts`

```ts
export interface PhonePort { publish(view: PhoneView): void }
/** Builds the phone page's handlers and a `sync()` that republishes the view. */
export function phoneLink(host: Host, port: PhonePort): { handlers: PhoneHost; sync(): void }
```
It needs to know what is on the glasses. Give `Nav` what is missing, kept minimal:
- a way to find the app screen in the stack (for example `find<T extends Screen>(is: (s: Screen) => s is T): T | undefined`, searched from the top), so the phone app is "the app screen in the stack, if any". A confirm, a recording, a busy screen, a notice or a question pushed over an app leaves it in the stack, and home or a list has none, which gives the same rule as #44's `phoneApp`.
- a way to tell which kind of screen is on top. Add an optional `readonly kind?: string` to `Screen` and set it in each screen factory (`'home'`, `'examples'`, `'mine'`, `'busy'`, `'notice'`, `'question'`, `'app'`, `'confirm'`, `'recording'`).

`sync()` publishes `{ apps, app, canChange, working }` by #44's rules: `canChange` when there is a phone app and the top screen is the app, a notice or a question, `working` when the top is busy.

Handlers, each matching #44's behaviour described in "Current state":
- `rename`: add a `rename(id, name)` to `AppsStore` built on `renameApp` from `rename.ts`. If the phone app is the renamed one, update its `session.spec`. If the top screen is the My apps list, replace it with a fresh one.
- `remove`: `AppsStore.remove`. If the removed app is the phone app, go home (and it must not be saved again on the way out: use the app screen's `retire()`). If the top is the My apps list, replace it with a fresh one, or go home when no apps are left.
- `open`: allowed when the top is the app, home, the example list or My apps. Use the same function the My apps screen uses to open a saved app. Leaving an open app saves its state through `leave(true)`, as it does for a double tap.
- `change`: `openRequest` with the phone app as the app to change.
- `answer`: when the top is a question screen, answer it. Give the question screen a small `answer(option: string)` method that its own list tap also uses.

`main.ts`: build the link after the `Host`, call `attachPhone(link.handlers)`, and call `link.sync()` after every draw (the function `Nav` is given to show a view is the place).

Tests in `runtime/test/phone-link.test.ts` with the fake host: `sync` on home (no app), on an app (app set, `canChange` true), under a busy screen pushed over the app (`working` true, `canChange` false), under a notice over the app (`canChange` true); `rename` with an empty name returns the error text; `rename` updates the open app's spec; `remove` of the open app goes home and does not save it again; `remove` while My apps shows refreshes the list; `open` from home opens the app; `open` while a recording is on top is ignored; `change` sends a request with the app as the one to change; `answer` passes the option to the question screen.

**Verify**: `npm run check` exits 0 with at least 12 new tests, `npm run build -w runtime` exits 0, `npm run host:check -w runtime` exits 0, and `grep -rn "phone.ts" runtime/src/host runtime/src/screens` prints nothing. Commit and push.

## Done criteria

- [ ] `npm run check` exits 0, `fail 0` everywhere
- [ ] `npm run build -w runtime` exits 0
- [ ] `npm run host:check -w runtime` exits 0
- [ ] `grep -rn "phone.ts\|api.ts" runtime/src/host runtime/src/screens | grep import` prints nothing
- [ ] `git diff origin/12-phone-page -- runtime/index.html runtime/src/describe.ts runtime/src/rename.ts` is empty
- [ ] `wc -l runtime/src/main.ts` is under 130

## STOP conditions

- A handler's behaviour in #44 cannot be reproduced without assigning screens from outside `Nav` in a way that bypasses `leave`. Report which one.
- `phone.ts` from #44 needs a change beyond exporting a type.
- `host:check` fails after step 3 and two fix attempts do not find the cause.

## Maintenance notes

- The phone page was clicked through live by the session that built #44, on the old structure. After this port its handlers are unit-tested, and the page is seen to render, but the buttons have not been clicked live again. Do that before the demo.
- If #44 changes after this plan was written, take the new versions of the unchanged files again and compare its `main.ts` diff with the handlers here.
