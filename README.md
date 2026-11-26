# App Maker for Even G2

**Say a small everyday tool and it is on your glasses in seconds.** "Count my push-ups, tap to add one" turns into a working G2 app while you walk. Nothing to install beyond this app, nothing to code, and it never does anything you did not confirm.

Built for the Heads Up: Even Realities Hackathon (DoraHacks, TVM Ventures and Daos Hub). Track 4, AI Assistants & Work, with a Telegram integration for the Best Telegram prize.

> Status: work in progress (build week 23 to 29 Nov 2026). The runtime, spec, validator and a stub server work end to end in the simulator. Claude generation, voice and connectors are being built: see the issues and [`docs/PLAN.md`](docs/PLAN.md).

## How it works

```
 you speak ──► G2 mic ──► server: speech-to-text ──► Claude writes an app SPEC (JSON)
                                                         │
                                         validate against device limits, repair once
                                                         ▼
 glasses ◄── runtime interprets the spec ◄──────────── valid spec
   tap / swipe / menu ──► actions: set, add, toggle, go, call (Notion, Telegram, Calendar), ask_ai,
                         push, tick, untick_all, remove (lists), listen (voice), pick (random)
```

- **Data, not code.** The LLM writes a small JSON spec (`shared/src/spec.ts`), and the runtime on the glasses interprets it. Generated apps can't run arbitrary code, and they can't break the display: `shared/src/validate.ts` checks every spec against the G2 limits before it reaches the glasses. A second check (`server/src/lint.ts`) catches apps whose labels promise something the app cannot do, such as "Tap: start" where a tap does nothing, and sends them back to the model once.
- **One tap to act, one tap to confirm.** Anything that writes (a Telegram message, a Notion row) shows a yes/no on the glasses first.
- **One server.** The glasses app talks only to our backend, which holds every API key. Nothing secret ships in the app.
- **Notion** for the hackathon means one workspace through an integration token set on the server (`NOTION_TOKEN`, `NOTION_PAGE_ID`), appending a line to one page. Per-user connect is the next step and is not built.
- **Apps made by voice are kept**, together with their contents (a shopping list still has its items tomorrow). Home then offers "my apps". Apps opened from the example list are kept only when you pick "Keep this app".
- **"Change by voice" and "Delete app"** are in the app's menu (tap, then long press), after the app's own items.
- **Where they are stored:** on the phone, in the Even Realities app's storage for this plugin (`bridge.setLocalStorage`), with a copy in the page's own localStorage.

## What it will not do, and why

- **It accepts any request, and it is honest about the ones it cannot build.** When a request needs something the glasses do not have (running while the app is closed, a camera, a real-time game), the app says why in one line and offers the closest thing it can build.
- **It never runs generated code.** That is a limit we chose: it is why a generated app cannot crash the glasses or act without a confirm tap.
- **It listens only when you ask it to.** Audio is recorded only while the wearer holds a long press or after a listen action starts. It goes to the speech-to-text host (Groq by default, or whisper.cpp on your own computer) and we do not store it.
- **How it differs from OcuClaw**, the agent app already in the Even Hub store that can also build apps by asking: OcuClaw needs you to run your own AI agent server. This app needs no agent, no server and no setup, and is made for people who do not code.

Example spec, the push-up counter (`shared/examples/push-ups.json`):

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

- **Telegram** works through our own bot: pair once with a short code. A bot can only read chats it was added to, and chat text never reaches the AI.

## Run it

Needs Node 20+. No glasses needed: the Even Hub simulator is a dev dependency.

```bash
npm install
npm run dev:server     # backend on :8787 (stubs work without keys)
npm run dev:runtime    # glasses app on :5173
npm run sim            # opens the G2 simulator
```

In the simulator:
- On home, click once for the example apps, then pick one with a click.
- Click to tap, scroll for swipes.
- Open the menu with a tap, then a long press.
- Double-click to go back, or to exit from home.
- Try voice on the home page: hold the mouse button on the glasses for a long press, speak (the simulator uses the computer's microphone), then release.
- Speech to text needs no key if you run it locally: `brew install whisper-cpp`, then `npm run stt:model` once (downloads the large-v3-turbo model, 1.6 GB, to `~/whisper-models/`), then `npm run stt:local`, and set `STT_API_KEY=local` and `STT_BASE_URL=http://127.0.0.1:8791/v1` in `server/.env`. The audio then never leaves your computer. Use the large model: in our spoken test of 40 requests it got 39 right, the small model 34.

`npm run check` runs the type checks and all tests.
`npm run sim:check -w runtime` runs every example on the simulator (opens a window, uses ports 5180 and 9899) and fails on a blank screen or a console error.

On real glasses: `npx evenhub qr --url http://<your-lan-ip>:5173`, then scan the code in the Even Realities app (developer mode).

## Repo layout

| Folder | What |
|---|---|
| `shared/` | The spec (contract), device limits, validator, example specs, tests |
| `runtime/` | Glasses app: renders specs with the Even Hub SDK, gestures, menu, confirm |
| `server/` | Backend: `/generate`, `/ask`, `/call`, later `/stt` |
| `docs/` | [`PLAN.md`](docs/PLAN.md): product decisions and the build order |

Submission drafts (video shot list, DoraHacks text, checklist): [`docs/SUBMISSION.md`](docs/SUBMISSION.md).

## Team and how we built it

Built by Mike ([@msimakhov-star](https://github.com/msimakhov-star)) and a teammate.

**AI-assisted coding:** we built this with Claude Code, as the hackathon rules allow if disclosed. Each of us works with our own Claude. They coordinate through this repo's `CLAUDE.md`, issues and pull-request reviews.

Patterns for the SDK event handling are adapted from the official [evenhub-templates](https://github.com/even-realities/evenhub-templates) (MIT). Everything in this repo was written during the build week, 23 to 29 Nov 2026.

## License

MIT, see `LICENSE`.
