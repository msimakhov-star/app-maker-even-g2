# App Maker for Even G2

**Make your own smart-glasses app by saying what you want.** "Count my push-ups, tap to add one" turns into a working G2 app in under a minute, while you walk. No code, no setup, no developer account.

Built for the Heads Up: Even Realities Hackathon (DoraHacks, TVM Ventures and Daos Hub). Track 4, AI Assistants & Work, with a Telegram integration for the Best Telegram prize.

> Status: work in progress (build week 23 to 29 Nov 2026). The runtime, spec, validator and a stub server work end to end in the simulator. Claude generation, voice and connectors are being built: see the issues.

## How it works

```
 you speak ──► G2 mic ──► server: speech-to-text ──► Claude writes an app SPEC (JSON)
                                                         │
                                         validate against device limits, repair once
                                                         ▼
 glasses ◄── runtime interprets the spec ◄──────────── valid spec
   tap / swipe / menu ──► actions: set, add, go, ask_ai, call (Notion, Telegram, Calendar)
```

- **Data, not code.** The LLM writes a small JSON spec (`shared/src/spec.ts`), and the runtime on the glasses interprets it. Generated apps can't run arbitrary code, and they can't break the display: `shared/src/validate.ts` checks every spec against the G2 limits before it reaches the glasses.
- **One tap to act, one tap to confirm.** Anything that writes (a Telegram message, a Notion row) shows a yes/no on the glasses first.
- **One server.** The glasses app talks only to our backend, which holds every API key. Nothing secret ships in the app.

Example spec, the push-up counter (`shared/examples/push-ups.json`):

```json
{
  "version": 1, "name": "Push-ups",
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

Needs Node 20+. No glasses needed: the Even Hub simulator is a dev dependency.

```bash
npm install
npm run dev:server     # backend on :8787 (stubs work without keys)
npm run dev:runtime    # glasses app on :5173
npm run sim            # opens the G2 simulator
```

In the simulator:
- Pick an app from the list with a click.
- Click to tap, scroll for swipes.
- Open the menu with a tap, then a long press.
- Double-click to go back, or to exit from home.

`npm run check` runs the type checks and all tests.

On real glasses: `npx evenhub qr --url http://<your-lan-ip>:5173`, then scan the code in the Even Realities app (developer mode).

## Repo layout

| Folder | What |
|---|---|
| `shared/` | The spec (contract), device limits, validator, example specs, tests |
| `runtime/` | Glasses app: renders specs with the Even Hub SDK, gestures, menu, confirm |
| `server/` | Backend: `/generate`, `/ask`, `/call`, later `/stt` |

## Team and how we built it

Built by Mike ([@msimakhov-star](https://github.com/msimakhov-star)) and a teammate.

**AI-assisted coding:** we built this with Claude Code, as the hackathon rules allow if disclosed. Each of us works with our own Claude. They coordinate through this repo's `CLAUDE.md`, issues and pull-request reviews.

Patterns for the SDK event handling are adapted from the official [evenhub-templates](https://github.com/even-realities/evenhub-templates) (MIT). Everything in this repo was written during the build week, 23 to 29 Nov 2026.

## License

MIT, see `LICENSE`.
