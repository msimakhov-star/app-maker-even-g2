# Architecture

How the app maker works, end to end. Written on 25 Nov 2026 and updated on 27 and 29 Nov, after the six contract pull requests (#29, #31, #49, #50, #75, #114) and the request edge (#106) merged. It describes `main` at 36e5fb9. Read `docs/HANDOFF.md` first for the state of the work; this file is the map of the code.

## 1. The system in one picture

```
 wearer                    phone (Even Realities app)                         our server (Node)              outside
 ──────                    ─────────────────────────────────────────────     ──────────────────────         ───────
 G2 glasses  ──BLE──►  WebView: runtime/  (the "host")                  
   mic, touchpads           main.ts wires: Nav (screen stack), Display,  ──►  POST /device   (no auth)
   576x288 green display    InputReader, AppsStore, phone page                 every other route needs
                            │                                                  "Authorization: Device id.secret"
 hold to talk ──PCM──►      │ hear(): records 16 kHz PCM ──────────────────►  POST /stt  ──────────────────► speech to text
                            │                                                   (Groq, or local whisper.cpp)
                            │ requests.ts: openRequest(text) ──────────────►  POST /generate ─────────────► Claude
                            │      { spec } | { question } | { cannot }         prompt + validate + lint
                            │ ◄──────────────────────────────────────────      + one repair round
                            │ validateSpec() again on the phone
                            │
                            │ screens/app.ts runs the spec with engine.ts
 taps, swipes, menu ──►     │   ask_ai ────────────────────────────────────►  POST /ask  ──────────────────► Claude
                            │   call (after a confirm tap on writes) ──────►  POST /call ──► connectors ──► Telegram Bot API
                            │                                                                              Notion API
                            │                                                  reminders.ts sends later ──► Telegram
 phone screen  ◄────────────  phone page (index.html, phone.ts): my apps,
                              what the open app does, "Change this app"
```

Three npm workspaces, one repo:

| Workspace | What it is | Runs where |
|---|---|---|
| `shared/` | The app format (the contract), the device limits, the validator, the example apps | Imported by both sides |
| `runtime/` | The glasses app: a web page inside the Even Realities phone app, drawing on the glasses through the Even Hub SDK | Phone WebView (in development: the desktop simulator) |
| `server/` | The backend: speech to text, app generation, run-time AI, connectors, the lock | Any machine the phone can reach (in the demo: the laptop) |

**The central idea: the model writes data, never code.** Every app is a JSON "spec" (`shared/src/spec.ts`). The server asks Claude for a spec, checks it, and sends it to the glasses, where `runtime/src/engine.ts` interprets it. Nothing the model writes is ever executed, so a generated app cannot do anything the format does not allow, and cannot break the display, because `validateSpec` checks every limit on both sides.

## 2. The app format: `shared/`

### 2.1 `shared/src/spec.ts`, version 2 (the contract)

An `AppSpec` is `{ version: 2, name, about?, state, start, pages }`. Its full source text, comments included, is pasted into the model's prompt, so **its doc comments are instructions to the model**. Change it only in a pull request labelled `contract`.

- **State:** named values of four kinds: string, number, boolean, list of strings. A key never changes kind. A ticked list item is stored with the prefix `[x] `.
- **Pages:** each has `containers` (text or list, at most 8), optional `on` handlers for `tap`, `swipe_up`, `swipe_down`, an optional `menu` (at most 10 items), and an optional `countdown`.
- **Containers:** `text` (with templates) or `list` (fixed `items`, or `itemsFrom` a list key, optionally with `ticks` and an `empty` line). Exactly one container per page takes input.
- **Actions:**

| Action | What it does |
|---|---|
| `set`, `add`, `toggle` | Change a scalar key. A write must match the key's kind (#31). |
| `go` | Go to another page. |
| `push`, `tick`, `untick_all`, `remove` | Change a list. `tick` and `remove selected` only inside a bound list's `onSelect`. |
| `listen` | Record the wearer's words into a string key. Nothing heard skips the rest of the actions. |
| `pick` | A random choice into a string key (coin, dice, who goes first). |
| `ask_ai` | One short model answer at run time into a string key (a quiz question, a summary). |
| `call` | Run a connector on the server. A connector that writes needs `confirm: true`. |

- **Countdown:** a number key of seconds on a page. While that page is on screen and the key is above 0, it goes down by 1 a second; at 0 its `then` actions run. Nothing counts while the app is closed.
- **Templates:** `{key}`, `{key:mmss}` (seconds as 1:30), `{list.length}`, `{list.left}`, `{list.done}`, and `{index}` / `{item}` inside a list's `onSelect`.
- **Connectors:**

| Connector | Kind | State |
|---|---|---|
| `telegram.send` | write, needs a confirm tap | Working, verified live (#25, #48, #50) |
| `telegram.read` | read: its text is never sent to the model | Working (#25) |
| `telegram.remind` | write: the server sends it later, so it arrives with the app closed | Working, verified live (#49) |
| `notion.append` | write | Built, never called live: no token yet (#30) |
| `notion.read`, `calendar.next` | read | Removed from the contract (#58): nothing behind them worked, so an app built on them would only say "not connected". |

### 2.2 `shared/src/limits.ts`

Every number the device or the format imposes: screen 576 x 288, 8 containers a page, 1,000 characters a page, lists of 20 items of 64 characters, 10 menu items with labels of 32 bytes, 12 pages, 8 actions a handler, names of 20 characters, reminders of 1 to 1,440 minutes. Both the validator and the renderer read them from here.

### 2.3 `shared/src/validate.ts`

`validateSpec(input)` returns `{ ok: true, spec }` or `{ ok: false, errors }`. Each error names its exact path (`pages.main.on.tap[1].to: ...`), because the errors are sent back to the model for its one repair. It enforces the shapes, the limits, the kinds of keys, where `tick` and `remove selected` may appear, and two safety rules:

- **Writes confirm:** a write connector without `confirm: true` is rejected.
- **Connector text never reaches the model:** a key that a read connector writes into is "tainted", taint spreads through `set`, `push` and `{item}`, and an `ask_ai` prompt that uses a tainted key is rejected. (Telegram's terms limit AI use of its data, and the text could carry instructions.)

It runs on the server before a spec leaves, and again on the glasses before a spec runs.

### 2.4 Examples: `shared/examples/*.json`

`push-ups`, `running-late`, `shopping-list`, `rest-timer`, `coin-flip`, `carbonara`, `intervals` (a timer with phases, #46) and `remind-me` (#49). They are three things at once: the patterns the model copies (they are in the prompt), the apps behind the "Example apps" list on the glasses (an exact match answers instantly, without a model call, #46), and test fixtures.

## 3. The server: `server/`

Plain `node:http`, no framework. `src/index.ts` starts it. `src/app.ts` is the request edge (#106): CORS, the Host check, registering a device, the lock, the body, and one `try` around all of it, so a request the server cannot read is answered (a malformed target is a 400), never an unhandled rejection. `src/routes.ts` is the endpoint table, and each handler checks its own input. `src/env.ts` is imported first so `server/.env` is loaded before any module reads it (#48: before that fix, the Telegram token was always empty).

### 3.1 Routes

| Route | Auth | In | Out |
|---|---|---|---|
| `GET /health` | none | | `{ ok: true }` |
| `POST /device` | none | | `{ id, secret }`, an anonymous device (#29) |
| `POST /generate` | device | `{ request, current?, answer? }` | `{ spec }` or `{ question, options }` or `{ cannot, closest? }`; 422 `{ errors }` |
| `POST /stt` | device | raw PCM, s16le, 16 kHz, mono, up to 30 s | `{ text }` (empty when nothing was said); 503 when no provider |
| `POST /ask` | device | `{ prompt }` | `{ text }`, at most 200 characters, plain |
| `POST /call` | device | `{ connector, args }` | `{ ok, text, code? }`; `code: 'not_paired'` starts pairing (#50) |
| `POST /telegram/pair` | device | | `{ code, botUsername }` |
| `GET /telegram/status` | device | | `{ paired }` |

`current` means "change this existing app". `answer` is the option the wearer picked for a clarifying question.

### 3.2 The lock: `src/lock.ts`, `src/body.ts` (#29)

- No sign-up: the glasses register an anonymous device on first use (`runtime/src/device.ts`) and send `Authorization: Device <id>.<secret>` on every call. Only a sha256 of each secret is stored, in `server/data/devices.json`.
- Daily caps per device (generate 60, ask 200, stt 120, call 60; new devices 50 per IP), set by `DAILY_CAP_*` (defaults in `lock.ts`). Behind a tunnel every device would share one IP, so the per-IP cap does not tell them apart; nothing is hosted, so this is not handled.
- CORS answers only `ALLOWED_ORIGINS` (default `http://localhost:5173`). The `Host` header must be localhost, an IP, or in `ALLOWED_HOSTS` (against DNS rebinding).
- A 401 makes the glasses register again once and retry.
- Every JSON body is capped at 256 KB (413), a malformed body or request target is a 400, `/ask` prompts over 4,000 characters and `/call` args that are not an object of strings are a 400, and a 500 never shows internal error text: only a `PublicError` carries its message to the client.
- **When you test from another origin or port, add it to `ALLOWED_ORIGINS`.** A phone on the LAN needs `http://<laptop-ip>:5173`.

### 3.3 Generation: `src/generate.ts`, `src/lint.ts`, `src/llm.ts`

`generateApp({ request, current?, answer? })`:

1. **Harden the input:** the request is capped at 500 characters and the answer at 64. `current` must pass `validateSpec`, and only the validated spec goes into the prompt.
2. **Instant answer:** the six example requests, matched exactly after normalising, return their example with no model call.
3. **Prompt:** what the glasses are, the full `spec.ts`, `LIMITS`, the examples, a list of what the glasses cannot do (run while closed, camera, sound, images, real-time games, live web data, other apps' notifications, add up spoken numbers), how to build common things (a list by voice is `listen` then `push`, a timer is a countdown, anything random is `pick`, short items on one list page, a reminder is `telegram.remind`, a page with a menu shows "Menu: tap, then hold"), and the three reply shapes. It also says to prefer a simpler honest app over a refusal, never to fake a capability, to treat a request phrased as a question as a request for an app, and to ask the one clarifying question only when the request names no task.
4. **Check:** pull out the JSON (a bare spec without the envelope is accepted), check the envelope, `validateSpec` it, then `lintSpec` it.
5. **One repair round** if the answer is invalid or the lint found something: the errors go back to the model once. A second valid answer is kept even if lint still finds something, so the lint can never turn a working app into a failure. Exception: a refusal's closest app that still has findings is dropped, because the refusal is true on its own.

**The lint** (`lint.ts`, #46) catches specs that are valid but untrue on screen, in narrow rules: "Tap" where a tap does nothing, swipe labels with no handler, a menu mentioned and missing, tick boxes that cannot be ticked or are typed by hand, a countdown that can never start, a clock with no countdown, a page nobody can reach, a `listen`, `pick` or `ask_ai` result nobody uses, and an `add` of 0.

**Model providers** (`llm.ts`), chosen by `pickLlm()`:

| When | Provider | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` is set | Anthropic SDK, model `GENERATE_MODEL` (default `claude-haiku-5-5`) | Effort low, 30 s timeout, 1 retry, the system prompt marked for caching (#42), `LLM_THINKING=off` optional, `LLM_DEBUG=1` logs token counts. **Never called for real: no key has been used yet.** |
| no key, `LLM_PROVIDER=claude-cli` | The local Claude Code CLI as the model | Development only. Every measurement so far went through this, so the seconds include CLI start-up. |
| neither | A keyword stub that returns an example | Lets the app run with no model at all (`host:check` uses it). |

### 3.4 Speech to text: `src/stt.ts`

PCM is wrapped in a WAV header and sent to an OpenAI-compatible transcription endpoint: Groq's `whisper-large-v3-turbo` by default (`STT_API_KEY`), or any host through `STT_BASE_URL` and `STT_MODEL`. In development a local whisper.cpp server works with `STT_API_KEY=local` (`npm run stt:local`, which defaults to the large-v3-turbo model, #73, and `npm run stt:model` downloads it, because the spoken eval scored the small model 35 of 40 by its checks and 34 of 40 read by hand, against 39 of 40 with large, `server/eval/SPOKEN.md` and `SPOKEN-READING.md`). With no key, `/stt` answers 503, or `STT_FAKE_TEXT` when that is set. `cleanTranscript` (#41) removes whisper's annotations (`[BLANK_AUDIO]`, `(water splashing)`), so noise comes back as empty text, which the glasses read as "nothing heard".

### 3.5 Run-time AI: `src/ask.ts` (#28)

One short model call for the `ask_ai` action. Plain text, at most 200 characters, no emoji or markdown, enforced on the server too.

### 3.6 Connectors: `src/connectors.ts`, `src/telegram.ts`, `src/notion.ts`, `src/reminders.ts`

- **Telegram** (`TELEGRAM_BOT_TOKEN`): pairing by a 6-character code that the wearer sends to the bot. Pairings are per device, in `server/data/telegram.json`. Send, read (capped at 200 characters, never sent to a model), and remind. Once a chat is paired the bot polls and answers `/help`, `/reminders`, `/cancel <n>` and `/unpair` (#86). `/call` and the Telegram routes answer 401 when no device id reaches them (`routes.ts`, #110).
- **Reminders** (#49): kept in `server/data/reminders.json`, sent by the server when due, rescheduled after a restart, at most 20 waiting per device, one retry.
- **Notion** (#30, `NOTION_TOKEN`, `NOTION_PAGE_ID`): appends one paragraph to one page shared with an internal integration.

`connectors.ts` holds one table with a runner for every connector name, so a connector without a runner does not compile (#110). The JSON state files (devices, Telegram, reminders) are written to a temp file and renamed, and a file that cannot be read is kept aside as `<file>.corrupt-<time>` instead of being overwritten (`json-file.ts`, #107).

All of `server/data/` is gitignored.

## 4. The glasses app: `runtime/`

### 4.1 Platform facts that shape the code

- The app is a web page in a WebView inside the Even Realities phone app. It draws on the glasses with containers (text, list, image), through `@evenrealities/even_hub_sdk`.
- One container per page receives input. A full rebuild of the page resets a list's selected row; a text-only update (`textContainerUpgrade`) does not (measured, #32).
- Input arrives as events: tap (with no event type, because CLICK is 0 and protobuf drops zeros), double tap, swipe up and down, long press and release, menu picks, audio frames.
- **On a list, a long press also fires a click on the selected row.** That is why home is a text page, and why a list click within 400 ms of a long-press release is ignored.
- Nothing runs while the phone app is in the background. Every network origin must be whitelisted in `runtime/app.json` and pass CORS.
- The root page's double tap must call `shutDownPageContainer(1)` (the system exit dialog), or Even Realities rejects the app.

### 4.2 Structure after the restructure (#45, with #47 and #50 on top)

`main.ts` (about 100 lines) only wires things together: it awaits the SDK bridge, builds storage, the saved-apps store, the display, one `Host` object, the screen stack and the phone link, then sends every input to the screen on top.

| Module | Role |
|---|---|
| `host/screen.ts` | `Screen` (`view()`, `on(input)`, `enter()`, `leave(removed)`, `kind`) and `Nav`, the screen stack: `reset`, `push`, `pop`, `popTo`, `replace`, `find`, `isTop`, `redraw`, `leaveAll` |
| `host/context.ts` | The `Host` interface: everything a screen may use (nav, api, mic, apps, status, reply, clock, random), so no screen imports the bridge or the network and every screen is tested with a fake |
| `host/display.ts` | The draw queue. Same page with only text changed means a text-only update, otherwise a rebuild. A failed draw is reported and the next one is a full rebuild. After `TILE_TRIES` (2) refused image writes in a row the tiles give up: numbers are drawn as text for good, until the display is made again. |
| `host/look.ts` | The `?graphs=` switch, read once from the page URL before the first draw (`main.ts`, and the harness): `static` turns off the ring, the scoreboard and the draw-in (a lone number is still a tile); `off` also turns off the tiles and the card style, so made apps draw as before #132. It only ever turns things off. |
| `host/input.ts` | `InputReader`: SDK events into a small typed `Input`, with the long-press guard |
| `host/hear.ts` | Records one utterance through the recording screen, then speech to text. Returns a result (text, or why nothing was heard), never a global. |
| `host/requests.ts` | `openRequest`, `handleOutcome`, `createByVoice`, `changeByVoice`, `applyChange`, `openSaved`. A reply that arrives after the wearer backed out is dropped. |
| `host/apps.ts` | `AppsStore`: the saved apps in memory plus one serial write chain |
| `host/phone-link.ts` | Tells the phone page what the glasses show, and carries out what the page asks (#47) |
| `host/card.ts` | The one layout every host screen uses, a card: a dim title on line 0, the body on lines 2 to 8, one dim gesture line on line 9, on a fixed line grid with three brightness levels (#95). Made apps use the same grid through `host/app-style.ts` (#144). |
| `host/app-style.ts` | Draws a made app in the card style, automatically and with no change to the app format (#144): the same containers in the same order, with a dim title on line 0, the body on the line grid, the gesture hints faint at the bottom. The layout comes from the page template only, so a changing value never moves a box. A page with its own layout, or one that does not fit, is left as it was. `AUTO_STYLE` off draws as before. |
| `host/pixel/` | Pixel drawing for the image tiles. `numbers.ts` draws a made app's lone number (a text container that is only `{count}`) as big pixel digits: the 5 x 7 font in `font.ts`, blocks of 3 to 5 px, at most 35 px tall, zero as a plain box (#132, #148). A countdown's number is drawn inside a ring that empties as the time runs out (`TIMER_RING`: thin digits, one image write a second, taken on purpose for the one screen about time; not measured on real glasses. `BIG_COUNTDOWN` stays off, so a countdown is never drawn as plain big digits). A score line `name {a} - {b} name` with two different number keys that both start at 0 and both go up with an `add` is drawn as a scoreboard (`SCOREBOARD`, `isScore`); other score lines stay text (#150). `stroke.ts` draws the ring's arc and the scoreboard's bar with hard square edges. A new tile draws in over three frames (`DRAW_IN`). `canvas.ts` is the bitmap. `charts.ts` and `diagram.ts` are drawing helpers that no screen uses yet. |
| `host/requests.ts` (errors) | `plainFailure` turns a failed request into one plain sentence for the lens and the status line; the technical text goes to the phone page's detail panel (#146). |
| `screens/*.ts` | `home`, `examples`, `mine`, `message` (busy and notice), `question`, `app`, `confirm`, `recording`, `heard` (#76), `telegram` (pairing, #50). The host screens are drawn as cards (#95 to #97: a busy card with cycling dots, a listening card with a level meter). |
| `engine.ts` | The pure interpreter: `runActions`, `tickCountdown`, `selectItem`, `currentPage`, `CountdownClock` |
| `render.ts` | A page plus state into SDK containers: bound lists, tick boxes, the empty line, clipping to the page budget, `textOnlyChanges`, the host menu |
| `voice.ts` | The pure recorder: loudness, stop on silence (1.5 s), give up with no speech (6 s), 15 s cap, and the verdict on what was recorded |
| `store.ts` | Pure saved-app operations: unique names, state migration on change, at most 19 kept, re-validated on load |
| `api.ts`, `device.ts` | The server client: one `ApiError`, timeouts, the device identity and re-registration on 401 (#29) |
| `phone.ts`, `describe.ts`, `rename.ts`, `index.html` | The phone page: my apps (open, rename, delete), a plain-language summary of the open app, "Change this app" by typing (#47) |

Screens are pushed on top of each other and popped. A confirm, a recording, "Working out what you said..." or a notice about an app sit on top of that same app screen, so its state (and a "Keep this app" done meanwhile) is never lost. The app screen saves its state when it is removed from the stack, not when it is merely covered, and its countdown only ticks while it is on top.

#45 is merged: the old single `runtime/src/main.ts` is gone and the four fixes of stage D are in.

### 4.3 What the wearer does

| Where | Input | Result |
|---|---|---|
| Home | hold, speak, release | Make an app by voice |
| Home | tap | My apps (most recent first, then "Example apps"), or the example list when nothing is saved |
| Home | double tap | The system exit dialog |
| An app | tap, swipe up, swipe down | That page's actions |
| An app | tap on a list row | The list's `onSelect` |
| An app | tap, then long press | The menu: the app's items, then "Keep this app" or "Change by voice" and "Delete app" |
| An app | double tap | Back home (the state is saved) |
| A confirm | tap / swipe or double tap | Yes / no |
| Recording | release, or tap / double tap | Send / cancel |

Apps made by voice are saved automatically. An example is only tried out until "Keep this app". Saved apps live in the Even Realities app's plugin storage, mirrored to the page's localStorage.

## 5. How things are checked

| Check | Command | Needs | What it proves |
|---|---|---|---|
| Typecheck and unit tests | `npm run check` | nothing | All three workspaces. On `main` (29 Nov, 36e5fb9): shared 66, runtime 404, server 171, 0 failed (405 runtime tests on be74e32, after #153). CI runs it on every pull request (#39). |
| Bundle | `npm run build -w runtime` | nothing | The glasses app compiles for the WebView |
| Spec harness | `npm run sim:check -w runtime` | a display | Every example and every stored spec renders and takes input in the simulator |
| Real-app flows | `npm run host:check -w runtime` | a display | Home, lists, an app, voice (with a stand-in phrase), saved apps in the simulator. Added by #45. The three fixes for the server lock are in (#74). It is 13 checks (start-up plus 12 steps) and passed all 13 on 29 Nov (36e5fb9). |
| Redraw cost | `npm run measure:redraw -w runtime` | a display | Text-only update against rebuild (#32) |
| 20-request tally | `npm run eval -w server` | a model provider | Which everyday requests become working apps (`server/eval/TALLY.md`) |
| Edits eval | `npm run eval:edits -w server` | a model provider | 8 "change this app" cases (#46) |
| Spoken eval | `npm run eval:spoken -w server` | a provider, speech to text, macOS `say` and `ffmpeg` | 40 requests spoken by 5 voices, from audio to app (merged, #52; results in `server/eval/SPOKEN.md`) |

Unit tests use `node:test` through `tsx`, in `<workspace>/test/*.test.ts`. The SDK-free modules (`engine`, `render`, `voice`, `store`, `input`, every screen through `test/fake-host.ts`) are tested directly.

## 6. Ports

| Port | Used by |
|---|---|
| 5173 | `npm run dev:runtime` (the glasses app) |
| 8787 | `npm run dev:server` |
| 9898 | `npm run sim:auto -w runtime` (simulator automation API) |
| 8791 | `npm run stt:local` (whisper.cpp, large-v3-turbo by default; `npm run stt:model` downloads it) |
| 5180 / 9899 | `sim:check` |
| 5181 / 9897 / 8797 | `host:check` |
| 5182 / 9902 | `measure:redraw` |

## 7. Simulator behaviour worth knowing

- When the simulator window is covered by other windows, page timers slow down and stop until the next input, so a countdown looks frozen. Keep it visible.
- The simulator keeps its storage between runs (saved apps, the device identity) per page origin.
- It takes the computer's microphone (`--aid <device>` picks one; `--list-audio-input-devices` lists them). On macOS, speech can be played into it through a virtual device such as BlackHole with `say -a "BlackHole 2ch" "..."`, which is how the voice flows were tested.
- It has an HTTP automation API (`--automation-port`): `POST /api/input`, `GET /api/screenshot/glasses`, `GET /api/screenshot/webview`, `GET /api/console`.
