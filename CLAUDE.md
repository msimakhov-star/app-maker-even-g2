# CLAUDE.md: shared rules for every Claude working in this repo

Two people build this app at the same time, each with their own Claude. You never talk to the other Claude directly. You coordinate through this file, the spec, GitHub issues and pull requests. Read this whole file at the start of every session.

## What we are building

A G2 smart-glasses app that lets someone with no engineering background make their own glasses app by voice, in a minute, while walking. The LLM writes a JSON app spec (data, never code). Our runtime on the glasses interprets the spec.

The build is for the Heads Up: Even Realities hackathon on DoraHacks: Track 4 (AI Assistants & Work), plus the Best Telegram prize. Deadline: **Sun 29 Nov 2026, 19:59 UK time**. Only work from 23 to 29 Nov counts.

## Start of every session

1. `git checkout main && git pull`
2. `gh issue list --assignee @me`, then `gh pr list`. Review any open PR from the other side before starting new work (see Reviews).
3. Pick ONE issue. Comment on it ("taking this") so the other side doesn't take it too.
4. `git checkout -b <issue-number>-<short-slug>`

## Who owns what

| Folder | Owner | What lives there |
|---|---|---|
| `runtime/` | Mike | The glasses app: renders specs, handles gestures, voice capture, saved apps |
| `server/` | teammate | Backend: spec generation with Claude, speech-to-text, `/ask`, connectors (Notion, Telegram, Calendar) |
| `shared/` | both | `spec.ts` (the contract), `limits.ts`, `validate.ts`, example specs |

- Only edit the other person's folder when an issue says so, and say so in the PR.
- **`shared/src/spec.ts` is the contract.** Change it only in a PR of its own that the other side approves before merge. Update `validate.ts`, its tests and the examples in the same PR.
- The HTTP endpoints in `server/src/index.ts` are also a contract (`runtime/src/api.ts` depends on them). Treat a change there the same way.

## Pull requests

- Small PRs, one issue each. The title says what changed, and the body says `Closes #<n>` plus how you tested it.
- Before opening: `npm run check` (typecheck plus all tests) must pass.
- Never push to `main` directly. Never force-push to someone else's branch.
- Never commit keys. They go in `server/.env` (gitignored); `.env.example` lists the names.

## Reviews (how the two Claudes check each other)

- Review the other side's PR with `gh pr diff <n>` and `gh pr checkout <n>`, then `npm run check`.
- If you can, run it in the simulator.
- Leave the review with `gh pr review <n> --approve` or `--request-changes -b "<what and why>"`.
- Check three things: does it break the contract, does it break a device limit (below), does `npm run check` pass?
- The author merges after an approval: `gh pr merge <n> --squash --delete-branch`.

## Run it

```bash
npm install
npm run dev:server     # http://localhost:8787 (stubs work without keys)
npm run dev:runtime    # http://localhost:5173
npm run sim            # G2 simulator window pointing at the runtime
npm run check          # typecheck + tests, run before every PR
```

Automated simulator checks: `npm run sim:auto -w runtime`, then use the HTTP API on port 9898:
- `GET /api/screenshot/glasses`
- `POST /api/input {"action":"click"|"double_click"|"up"|"down"|"long_press"|"context_menu"}`
- `GET /api/console`

## Device limits (never break these; validate.ts enforces them)

From the Even Hub docs (display and contextual-menu pages, checked 25 Nov 2026):
- Screen: 576 x 288, monochrome green. One fixed font, and no emoji (unsupported characters are dropped silently).
- Per page: at most 8 text/list containers and 4 images. Container names up to 16 chars. Up to 1,000 characters per page create or rebuild.
- Lists: up to 20 items of up to 64 chars each.
- Exactly one container per page receives input (`isEventCapture`).
- Contextual menu: up to 10 items. Labels are at most 32 UTF-8 bytes (not characters). The user opens it with a tap, then a long press.
- Root page double-tap must call `shutDownPageContainer(1)`, the system exit dialog, or Even Realities rejects the app.
- Network: every origin must be in `runtime/app.json` and pass CORS. The runtime therefore talks only to our server.
- No background running: the WebView is suspended when the phone app goes to the background.

Gestures seen in the simulator:
- Tap arrives with no eventType (CLICK is 0 and gets dropped).
- Swipe down is SCROLL_BOTTOM_EVENT (2), swipe up is SCROLL_TOP_EVENT (1).
- Menu picks arrive as `menuItemClickEvent.itemID`, wrapped in FOREGROUND_ENTER (4) and FOREGROUND_EXIT (5) events.

## Safety rules for generated apps (part of the score)

- The LLM outputs a spec only. Nothing from the LLM is ever executed as code.
- Every spec is validated on the server AND again on the glasses before it runs.
- Connectors that write (`notion.append`, `telegram.send`) need `confirm: true`. The user taps "yes" on the glasses before anything is sent.
- The LLM sees the user's spoken request. It never sees Telegram chat content (Telegram's terms limit AI use of its data).

## Code style

- TypeScript, strict. Small pure functions where possible: `engine.ts` and `validate.ts` are tested without glasses or network. Keep them that way.
- Comments explain why, not what.
- New behaviour needs a test in `shared/test` or `runtime/test`.
