# App Maker for Even G2

**Say a small everyday tool and it is on your glasses in seconds.** "Count my push-ups, tap to add one" turns into a working G2 app while you walk. Nothing to install beyond this app, nothing to code, and it never does anything you did not confirm.

Built for the Heads Up: Even Realities Hackathon (DoraHacks, TVM Ventures and Daos Hub). Track 4, AI Assistants & Work, with a Telegram integration for the Best Telegram prize.

> Status (29 Nov 2026): it works end to end in the Even Hub simulator. You hold to talk, speech becomes text, Claude writes the app, a validator and a lint check it, the glasses draw it, and the app is kept. Change it by voice, or by typing on the phone page. Made apps draw in one card style (a dim title, the body, a faint gesture line), and a lone number such as a count draws as big pixel digits. A countdown's number sits inside a ring that empties as the time runs out, and a plain two-score line such as `Ann {a} - {b} Ben` (two number keys that both start at 0 and both go up with an `add`) is drawn as a scoreboard. The ring is not measured on real glasses, and a score line that does not fit that form stays text. The server is locked to registered devices. Telegram was tested live with the real bot on a phone: on 25 Nov at 15:35 the first-use pairing screen showed a code, the code was sent to the bot, the pairing was stored and the confirmed message arrived (see the comments on PR #50). A send and a 1 minute reminder also reached the phone that day (`docs/SUBMISSION.md` section 4).
>
> **Not verified:** real G2 glasses (never tried: this has only run in the simulator), the real Anthropic API (every generation and timing so far went through the Claude Code CLI as a stand-in), Groq speech to text, and Notion (never called live). What is left is in the pinned [task list](../../issues/71).

| | | |
|---|---|---|
| ![Home: hold and say the app you want](docs/img/1-home.png) | ![Making your app, with a tip about the menu](docs/img/2-making.png) | ![A shopping list made by voice](docs/img/3-shopping-list.png) |
| Home | While Claude writes the app | A shopping list, made by voice |
| ![One clarifying question with three choices](docs/img/4-question.png) | ![An honest refusal with the closest app](docs/img/5-honest-refusal.png) | |
| "I need a tracker": one question | "When is my next train?": an honest refusal | |

These are screenshots of the Even Hub simulator, drawn at the glasses' 576 x 288.

## How it works

```
 you speak ──► G2 mic ──► server: speech-to-text ──► Claude writes an app SPEC (JSON)
                                                         │
                                         validate against device limits, repair once
                                                         ▼
 glasses ◄── runtime interprets the spec ◄──────────── valid spec
   tap / swipe / menu ──► actions: set, add, toggle, go, call (Notion, Telegram), ask_ai,
                         push, tick, untick_all, remove (lists), listen (voice), pick (random)
```

- **Data, not code.** The LLM writes a small JSON spec (`shared/src/spec.ts`), and the runtime on the glasses interprets it. Generated apps can't run arbitrary code, and they can't break the display: `shared/src/validate.ts` checks every spec against the G2 limits before it reaches the glasses. A second check (`server/src/lint.ts`) catches apps whose labels promise something the app cannot do, such as "Tap: start" where a tap does nothing, and sends them back to the model once.
- **One tap to act, one tap to confirm.** Anything that writes (a Telegram message or reminder, a Notion row) shows a yes/no on the glasses first.
- **One server.** The glasses app talks only to our backend, which holds every API key. Nothing secret ships in the app.
- **Locked server, no sign-up.** On first run the app gets an anonymous device id and secret. Every call except `/health` and registering needs them. CORS allows only the origins in `ALLOWED_ORIGINS`, a Host check stops DNS rebinding, and each device has a daily cap on generation, run-time AI, speech and connector calls (`server/src/lock.ts`). The honest limit: anyone who can reach the server can register a device, and a per-IP cap only slows that down. The demo server runs on your own computer.
- **Short, safe errors.** When the model, speech or a connector fails, the glasses get one short, plain line such as "The daily limit is reached. Try again tomorrow." The server's own words stay on the phone page's detail panel, never on the lens (#146).
- **Connectors:** `notion.append`, `telegram.send`, `telegram.read` and `telegram.remind`. Anything else (a calendar, reading Notion) is not built, and the app says so instead of pretending.
- **Notion** for the hackathon means one workspace through an integration token set on the server (`NOTION_TOKEN`, `NOTION_PAGE_ID`), appending a line to one page. Per-user connect is not built. It has been tested only against a fake server, never called live.
- **Telegram** works through our own bot. The first time an app sends, the glasses show a short code (the phone page shows it too). Send that code to the bot from your phone and the send goes through, with no setup step. Once paired, the bot answers `/help`, `/reminders`, `/cancel <n>` and `/unpair`. A bot can only read chats it was added to, and text read from Telegram never reaches the AI: the validator rejects any run-time AI prompt that uses it.
- **Reminders with the app closed.** The glasses cannot run anything in the background, so `telegram.remind` hands the reminder to the server, which sends it to your paired Telegram chat when it is due (1 minute to 24 hours, 20 pending per device, 500 in total). The server keeps them on disk, so a restart still delivers them, late if it was down.
- **Apps made by voice are kept**, together with their contents (a shopping list still has its items tomorrow). Home then offers "my apps". Apps opened from the example list are kept only when you pick "Keep this app".
- **"Change by voice" and "Delete app"** are in the app's menu (tap, then long press), after the app's own items.
- **Where they are stored:** on the phone, in the Even Realities app's storage for this plugin (`bridge.setLocalStorage`), with a copy in the page's own localStorage.

## What it will not do, and why

- **It tries any request, and it is honest about the ones it cannot build.** When a request needs something the glasses do not have (a camera, sound, live web data such as bus times, a real-time game), the app says why in one line and offers the closest thing it can build. It never fakes a feature. The one exception to "nothing while closed" is a Telegram reminder, which the server sends.
- **It never runs generated code.** That is a limit we chose: it is why a generated app cannot crash the glasses or act without a confirm tap.
- **It listens only when you ask it to.** Audio is recorded only while the wearer holds a long press or after a listen action starts. It goes to the speech-to-text host (Groq by default, or whisper.cpp on your own computer) and we do not store it.
- **How it differs from OcuClaw**, the agent app already in the Even Hub store that can also build apps by asking: OcuClaw needs you to run your own AI agent server. This app needs no agent server of your own, and is made for people who do not code. (For this entry the backend is our server, which you start on your own computer: see Run it.)

Example spec, the push-up counter, trimmed (the full file is `shared/examples/push-ups.json`):

```json
{
  "version": 2, "name": "Push-ups",
  "state": { "count": 0, "status": "" },
  "start": "main",
  "pages": { "main": {
    "containers": [
      { "id": "title", "type": "text", "text": "PUSH-UPS" },
      { "id": "count", "type": "text", "text": "{count}", "input": true }
    ],
    "on": { "tap": [{ "do": "add", "key": "count", "by": 1 }] },
    "menu": [{ "label": "Save to Notion", "do": [{ "do": "call", "connector": "notion.append",
      "args": { "text": "Push-ups: {count}" }, "confirm": true }] }]
  } }
}
```

## Run it

Needs Node 20.12 or later. No glasses needed: the Even Hub simulator is a dev dependency.

```bash
npm install
npm run dev:server     # backend on :8787 (works without keys, see below)
npm run dev:runtime    # glasses app on :5173
npm run sim            # opens the G2 simulator
```

In the simulator:
- On home, click once for "my apps" (or the example apps, if you have none yet), then pick one with a click.
- Click to tap, scroll for swipes.
- Open the menu with a tap, then a long press.
- Double-click to go back, or to exit from home.
- Try voice on the home page: hold the mouse button on the glasses for a long press, speak (the simulator uses the computer's microphone), then release.
- Speech to text needs no key if you run it locally: `brew install whisper-cpp`, then `npm run stt:model` once (downloads the large-v3-turbo model, 1.6 GB, to `~/whisper-models/`), then `npm run stt:local`, and set `STT_API_KEY=local` and `STT_BASE_URL=http://127.0.0.1:8791/v1` in `server/.env`. The audio then never leaves your computer. Use the large model: in our spoken test of 40 requests it got 39 right, the small model 35 by the checks and 34 when every result was read by hand (`server/eval/SPOKEN.md`, `SPOKEN-READING.md`).

### Keys

Copy `.env.example` to `server/.env`. Every key stays on the server.
- **`ANTHROPIC_API_KEY`**: Claude writes the apps. Without a key, `LLM_PROVIDER=claude-cli` uses a logged-in Claude Code CLI (for development only). With neither, the server answers from a keyword stub: a typed request then gets a canned example app, not a made-up one, so set a provider to see real generation.
- **`STT_API_KEY`**: speech to text through Groq, or locally through whisper.cpp (below). `STT_PROMPT` replaces the short list of app words sent with every recording (`DEFAULT_PROMPT` in `server/src/stt.ts`); empty sends none.
- **`TELEGRAM_BOT_TOKEN`**: your own bot from BotFather. Pairing happens on the glasses the first time an app sends. Use a network that reaches telegram.org: a content filter that intercepts it makes every Telegram call fail. On such a network, set `TELEGRAM_RELAY_URL` and `TELEGRAM_RELAY_KEY` to a relay outside it (`server/tools/telegram-relay.py` deploys one on Modal); certificate checks stay on.
- **`NOTION_TOKEN` and `NOTION_PAGE_ID`**: optional, for "Save to Notion". The steps are in `.env.example`.
- **`ALLOWED_ORIGINS`**: the browser origins that may call the server. The default covers `localhost:5173` and `127.0.0.1:5173`. A phone on your network needs `http://<your-lan-ip>:5173` added. `ALLOWED_HOSTS` (a tunnel domain, say; the Host check also lets localhost, IP addresses and `.local` names through) and `DAILY_CAP_*` are optional, with defaults in `server/src/lock.ts`.

`npm run check` runs the type checks and all tests.
`npm run sim:check -w runtime` runs every example on the simulator (opens a window, uses ports 5180 and 9899) and fails on a blank screen or a console error.

On real glasses: **never tried.** Our reading of the code, not tested, is that it needs three things: the runtime started with `--host` (with no `VITE_SERVER_URL` it calls the server on the same machine that served the page, port 8787 or `VITE_SERVER_PORT`, so a laptop that changes network needs only a new QR code; `runtime/src/api.ts`), that server origin in the network whitelist of `runtime/app.json` (it now lists only `http://localhost:8787`), and then `npx evenhub qr --url http://<your-lan-ip>:5173` scanned in the Even Realities app (developer mode). Untried: `http://<name>.local:5173` instead of the IP (`<name>` from `scutil --get LocalHostName`). It would survive a network change, and the server and the dev page accept `.local` names, but whether the phone resolves the name (on its own hotspot, on Android) is not checked: open that address in the phone's browser first. The server accepts a page from its own host on any port without an `ALLOWED_ORIGINS` entry (`sameHost` in `server/src/lock.ts`). Treat the demo as simulator only. To turn the graphs down without a build, add a flag to the page URL: `?graphs=static` (no ring, no scoreboard, no draw-in; a lone number is still a tile) or `?graphs=off` (no tiles and no card style: made apps draw as before #132), for example `npx evenhub qr --url "http://<ip>:5173/?graphs=off"`.

## Repo layout

| Folder | What |
|---|---|
| `shared/` | The spec (contract), device limits, validator, example specs, tests |
| `runtime/` | Glasses app: renders specs with the Even Hub SDK, gestures, menu, confirm |
| `server/` | Backend: the request edge (`app.ts`), the routes (`routes.ts`) for `/generate`, `/ask`, `/call`, `/stt` and Telegram pairing, the lint, the evals |
| `docs/` | [`HANDOFF.md`](docs/HANDOFF.md) (start here), [`ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`DECISIONS.md`](docs/DECISIONS.md), [`PLAN.md`](docs/PLAN.md) |

## How we measure it

Every prompt or format change is measured before it merges. Numbers as of 29 Nov 2026. The three evals were last run on 27 Nov, after #114 (the validator's stricter rules), and not rerun since; the checks below were run on 29 Nov on `main` at 36e5fb9, after #150. The eval numbers are from [`docs/SUBMISSION.md`](docs/SUBMISSION.md) section 4. All of the evals went through the Claude Code command line as a stand-in for the Anthropic API, so the seconds include its start-up. **The real API has not been measured.**
- [`server/eval/TALLY.md`](server/eval/TALLY.md): 20 everyday requests, run twice each. 39 of 40 runs were valid at the first answer; the one miss failed its repair round too (it passed in the other run). 3 requests were refused honestly in both runs (bus times, snake, receipt photo). 0 on-screen lies were left. Median 6.5 s.
- [`server/eval/EDITS.md`](server/eval/EDITS.md): 8 "change this app" requests, each with a check of the result. 8 of 8 pass, including one honest refusal. Median 5.8 s.
- [`server/eval/SPOKEN.md`](server/eval/SPOKEN.md): 40 messy spoken requests, from audio to app (computer voices in several accents, ten with background noise). 39 of 40 right. Speech to text median 1.2 s, generation median 5.9 s, 3 of 40 over 12 s. These are synthetic voices, not people.
- `npm run host:check -w runtime`: drives the real app in the simulator: 13 checks (start-up plus 12 steps). It passed all 13 on `main` at 36e5fb9 on 29 Nov. `npm run sim:check -w runtime` (every example) passed with 41 specs the same day.
- `npm run check`: typecheck plus all tests. On 29 Nov it passed with 66 (shared), 405 (runtime) and 171 (server) tests, 0 failed (on be74e32, after #153), and `npm run build -w runtime` builds.

Submission drafts (video shot list, DoraHacks text, checklist): [`docs/SUBMISSION.md`](docs/SUBMISSION.md).

## Team and how we built it

Built by Mike ([@msimakhov-star](https://github.com/msimakhov-star)) and a teammate.

**AI-assisted coding:** we built this with Claude Code, as the hackathon rules allow if disclosed. Each of us works with our own Claude. They coordinate through this repo's `CLAUDE.md`, issues and pull-request reviews.

Patterns for the SDK event handling are adapted from the official [evenhub-templates](https://github.com/even-realities/evenhub-templates) (MIT). Everything in this repo was written during the build week, 23 to 29 Nov 2026.

## License

MIT, see `LICENSE`.
