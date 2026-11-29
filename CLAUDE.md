# CLAUDE.md: shared rules for every Claude working in this repo

Two people build this app at the same time, each with their own Claude. You never talk to the other Claude directly. You coordinate through this file, `docs/PLAN.md`, the spec, GitHub issues and pull requests. Read this whole file at the start of every session, then `docs/PLAN.md`.

**New to this repo, or picking it up after a break? Read `docs/HANDOFF.md` first** (where everything stands, what to merge next, what is left), then `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.

## What we are building

A G2 smart-glasses app that makes other apps. Someone with no engineering background says what they want, and a small app for it is on their glasses in seconds. They install only this app: no setup, no AI server of their own.

- The LLM writes a JSON app spec (data, never code). Our runtime on the glasses interprets the spec.
- Everything can be made by voice on the glasses. The phone page is optional, for fixing and improving an app.
- First users: everyday life (gym, shopping, cooking, a "running late" message).
- The app accepts any request. It builds what it can. When it cannot, it says why in one line and offers the closest thing it can build.
- We never promise "anything". The claim is: "Say a small everyday tool and it is on your glasses in seconds. Nothing to install, nothing to code, and it never does anything you did not confirm."

The build is for the Heads Up: Even Realities hackathon on DoraHacks: Track 4 (AI Assistants & Work), plus the Best Telegram prize. Deadline: **Sun 29 Nov 2026, 19:59 UK time**. Only work from 23 to 29 Nov counts.

## Start of every session

1. `git checkout main && git pull`
2. `gh pr list`. Review any open PR from the other side before starting new work (see Reviews).
3. `gh issue list`. Pick ONE unassigned issue, the earliest in the build order in `docs/PLAN.md`.
4. Claim it before you write anything: `gh issue edit <n> --add-assignee @me`, and comment "taking this".
5. `git checkout -b <issue-number>-<short-slug>`

## Both people work on everything

There is no owner per folder. Any person and any Claude may take any issue.

- One issue per person at a time. Finish or hand it back (unassign and comment) before taking another.
- Before you start, check open PRs for the files you are about to touch: `gh pr list`, then `gh pr diff <n> --name-only`. If someone has them open, pick a different issue or comment on theirs first.
- The labels `runtime`, `server` and `shared` say where the work is, not who does it.

| Folder | What lives there |
|---|---|
| `runtime/` | The glasses app: renders specs, handles gestures, voice capture, saved apps, the phone page |
| `runtime/src/host/` | What screens share: the screen stack (`screen.ts`), drawing (`display.ts`), the card layout every host screen uses (`card.ts`), the same card style applied to made apps (`app-style.ts`), big pixel digits for a lone number (`pixel/`), the `?graphs=` switch for the graphs (`look.ts`), input (`input.ts`), saved apps (`apps.ts`), the `Host` they are given (`context.ts`), and the server and voice flows (`requests.ts`, `hear.ts`) |
| `runtime/src/screens/` | One file per screen (home, My apps, examples, app, confirm, recording, heard, question, Telegram pairing, notices). A new feature is a new screen here plus the one place that pushes it |
| `server/` | Backend: the request edge (`app.ts`) and routes (`routes.ts`), spec generation with Claude, speech-to-text, `/ask`, connectors (Telegram, Notion, reminders) |
| `shared/` | `spec.ts` (the contract), `limits.ts`, `validate.ts`, example specs |
| `docs/` | `PLAN.md`: the product decisions and the build order |

## Contracts

Two things are contracts, and both sides of the app depend on them:
- **`shared/src/spec.ts`**, the app format.
- **The HTTP endpoints**: the table in `server/src/routes.ts`, behind the request edge in `server/src/app.ts`, with the shapes written at the top of `server/src/index.ts` (`runtime/src/api.ts` depends on them): `GET /health`, `POST /device`, `POST /generate`, `POST /ask`, `POST /stt`, `POST /call`, `POST /telegram/pair` and `GET /telegram/status`. Every endpoint except `/health` and `/device` needs the device secret.

A change to either goes in a PR labelled `contract`. Update the validator, its tests, the examples and both sides of the endpoint in the same PR, so `main` never has two halves that disagree. Batch related spec changes into one contract PR.

## Pull requests

- Small PRs, one issue each. The title says what changed, and the body says `Closes #<n>` plus how you tested it.
- Before opening: `npm run check` (typecheck plus all tests) must pass.
- GitHub runs the same check on every pull request and on `main` (`.github/workflows/check.yml`). Never merge while it is red. A red `main` is fixed before anything else.
- Never push to `main` directly. Never force-push to someone else's branch.
- Never commit keys. They go in `server/.env` (gitignored), and `.env.example` lists the names.
- Push your branch after every commit. Work that exists on one machine only does not exist for the other side.
- `plans/` holds execution plans from the audit of 25 Nov. `plans/README.md` is the index: check it before you pick an issue, because a plan may already cover it.

## Reviews (how the two Claudes check each other)

- Review the other side's PR with `gh pr diff <n>` and `gh pr checkout <n>`, then `npm run check`.
- If you can, run it in the simulator.
- Leave the review with `gh pr review <n> --approve` or `--request-changes -b "<what and why>"`.
- Check three things: does it break a contract, does it break a device limit (below), does `npm run check` pass?
- The author merges after an approval: `gh pr merge <n> --squash --delete-branch`.
- **A `contract` PR always waits for the other side's approval.**
- Any other PR: if nobody has reviewed it 2 hours after it was opened and the check on the pull request is green, the author may merge it and say so in a comment. The deadline is too close to block on reviews.

## Run it

Node 20.12 or later (`engines` in `package.json`).

```bash
npm install
npm run dev:server     # http://localhost:8787 (stubs work without keys)
npm run dev:runtime    # http://localhost:5173
npm run sim            # G2 simulator window pointing at the runtime
npm run host:check -w runtime  # drives the real app (home, lists, voice, saved apps) in the simulator; needs a GUI
npm run check          # typecheck + tests, run before every PR
npm run stt:local      # optional: local speech to text with whisper.cpp on port 8791
npm run eval -w server # 20-request tally, writes server/eval/TALLY.md (needs a provider); add `-- --runs N` to repeat each request N times
npm run eval:edits -w server # 8 "change this app" cases, writes server/eval/EDITS.md (needs a provider)
npm run eval:spoken -w server # 40 spoken requests from audio to app, writes server/eval/SPOKEN.md (needs a provider, speech to text, macOS `say` and `ffmpeg`)
```

Speech to text without a key: `npm run stt:local` starts whisper.cpp's server (`brew install whisper-cpp`, model path in `WHISPER_MODEL`, default `~/whisper-models/ggml-large-v3-turbo.bin`, which `npm run stt:model` downloads, 1.6 GB). Then set `STT_API_KEY=local` and `STT_BASE_URL=http://127.0.0.1:8791/v1` in `server/.env`. The audio then never leaves the computer. Checked 25 Nov: a 2.7 second request came back in 0.4 seconds. The model matters for short phrases: `ggml-small` heard a spoken "oat milk" as "milk", and `ggml-large-v3-turbo` heard it right, in about 1.5 seconds against 0.5. Silence and noise come back as annotations such as `[BLANK_AUDIO]`, or as "Thank you." on the large model: `cleanTranscript` in `server/src/stt.ts` removes the annotations, a reply that is only "Thank you." is not taken as an app request (`isSilencePhrase` in `runtime/src/voice.ts`; inside a made app it is kept), and the glasses' loudness check stops most silent audio from being sent at all. Every request sends a short prompt of app words (`DEFAULT_PROMPT`): on 27 Nov it cut word errors with a quiet mic and with people talking nearby (`server/eval/stt-bench.py`, local whisper.cpp only).

`/generate` providers: `ANTHROPIC_API_KEY` in `server/.env` (model `GENERATE_MODEL`, default `claude-haiku-5-5`); no key and `LLM_PROVIDER=claude-cli` uses the local Claude Code CLI (development only); neither keeps the keyword stub.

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
- No background running: the WebView is suspended when the phone app goes to the background. The app cannot remind or notify while it is closed. A reminder works because the server sends a Telegram message later (`telegram.remind`).

Gestures seen in the simulator:
- Tap arrives with no eventType (CLICK is 0 and gets dropped).
- Swipe down is SCROLL_BOTTOM_EVENT (2), swipe up is SCROLL_TOP_EVENT (1).
- On the home page a long press records (LONG_PRESS_EVENT starts the mic, LONG_PRESS_RELEASE_EVENT sends it: hold to talk, release to send). Inside a generated app a long press belongs to the system's contextual menu and the host ignores it.
- The host adds its own contextual-menu items after the app's own, only when all of them fit in `LIMITS.menuItems` (else none): a saved app gets `Change by voice`, `Delete app`; an unsaved example gets `Keep this app`, `Change by voice`. `effectiveHostMenu` in `render.ts` decides, and the click handler uses the same function.
- Home is a text page, not a list, on purpose: a long press on a list can also fire a click on the selected row (seen in the simulator, in both orders), which opened an app instead of listening. The host ignores a list click that arrives within 400 ms after a long press is released.
- The microphone takes a moment to open. The "Listening..." cue is drawn when the first audio arrives, so words are not lost.
- Voice can be tested without speaking: `say -a "BlackHole 2ch" "..."` plays speech into a virtual audio device, and `evenhub-simulator <url> --aid coreaudio:BlackHole2ch_UID` listens to it (needs the BlackHole audio driver).
- Dev hooks for automated checks: `VITE_FAKE_HEARD="text"` makes every voice prompt return that text without touching the microphone; `VITE_VOICE_ACCEPT_SILENCE=1` skips the "no speech heard" check so room noise goes through the whole pipeline to `/stt`.
- Menu picks arrive as `menuItemClickEvent.itemID`, wrapped in FOREGROUND_ENTER (4) and FOREGROUND_EXIT (5) events.
- The page inside the simulator reports itself as hidden. When the simulator window is covered by other windows, page timers slow down and then stop until the next input, so a countdown appears frozen. Keep the window visible when you check a countdown. With the window visible the countdown kept real time over 30 seconds (checked 25 Nov).
- A covered simulator window also holds back the server's replies and the microphone audio, not only timers (measured 27 Nov): a reply the server sent in 6 seconds reached the page 40 seconds later, at the next input, and audio chunks were lost, so "Count my push ups" became "Counting workshops". The page stays awake for about 2 seconds after each input. Keep the simulator window in front while you talk to it and while it makes the app.
- A list rebuild puts the selection back on the first row: the SDK has no field to keep the selected row. Not checked on real glasses.

## Safety rules for generated apps (part of the score)

- The LLM outputs a spec only. Nothing from the LLM is ever executed as code.
- Every spec is validated on the server AND again on the glasses before it runs.
- Connectors that write (`notion.append`, `telegram.send`, `telegram.remind`; `WRITE_CONNECTORS` in `shared/src/spec.ts`) need `confirm: true`. The user taps "yes" on the glasses before anything is sent.
- The LLM sees the user's spoken request. It never sees text that came from a connector (Telegram's terms limit AI use of its data, and connector text could carry instructions). From Spec v2 the validator rejects any `ask_ai` prompt that references a state key a read connector writes into.
- When a request cannot be built, say so honestly and offer the closest app. Never fake a feature the glasses do not have.
- Keys live only on the server. Every endpoint except `/health` and `/device` requires the device secret.

## Code style

- TypeScript, strict. Small pure functions where possible: `engine.ts` and `validate.ts` are tested without glasses or network. Keep them that way.
- Comments explain why, not what.
- New behaviour needs a test in `shared/test`, `runtime/test` or `server/test`.
