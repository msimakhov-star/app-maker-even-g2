# Start here: handoff

Written on 25 Nov 2026 between 16:00 and 17:00 UK time, and updated on 26 and 29 Nov, so that `ksoc51221-dotcom` and his Claude can take the work from here. It brings together the state reported by all three of Mike's Claude sessions and what GitHub shows. It says where everything stands, what is being merged and what waits for you, what works and what does not, and what is left before the deadline.

**Update, 26 Nov:** sections 2 to 5 now describe `main` after the five contract pull requests merged: #29 (server lock), #50 (Telegram pairing at first use), #31 (validator hardening), #75 (removed `calendar.next` and `notion.read`, #58) and #49 (reminders with the app closed). Issues #58, #15, #17, #55 and #68 are closed. The live state is the pinned task list, issue #71.

**Update, 29 Nov (final sync, `main` at 36e5fb9):** since 26 Nov these merged: #114 (the validator rejects a send or save without text and a reminder with non-number minutes; a contract change), #132 (a lone number in a made app draws as big pixel digits), #139 (Telegram through an optional relay on a filtered network, D31), #140 and #142 (eval reruns), #141 (phone page redesign with a live glasses lens), #144 (made apps draw in the card style automatically, `runtime/src/host/app-style.ts`; no app-format change), #146 (a failed app request shows plain words on the glasses), #148 (big numbers are smaller pixel digits, at most 35 px tall) and #150 (auto graphs, merged at about 14:05 UK after review, the last feature: a countdown's number is drawn inside a ring that empties as the time runs out, a score line `name {a} - {b} name` with two number keys that both start at 0 and both go up with an `add` is drawn as a scoreboard, a new tile draws in over three frames, and `?graphs=static` or `?graphs=off` on the page URL turns the graphs down; `runtime/src/host/look.ts`). The ring is not measured on real glasses. No pull request of the partner's is open. The feature freeze has passed.

**Deadline: Sun 29 Nov 2026, 19:59 UK time** (DoraHacks, Heads Up: Even Realities hackathon, Track 4 plus the Best Telegram prize). Aim to submit by 16:00.

## Read in this order

1. This file.
2. `CLAUDE.md`: the working rules for both Claudes (claim an issue, small pull requests, contracts, reviews, device limits, safety rules).
3. `docs/ARCHITECTURE.md`: how the code works, end to end.
4. `docs/DECISIONS.md`: every decision with its reason, and the ones still open.
5. `docs/PLAN.md`: the original plan of 25 Nov morning. Its build order is done; read it for the product reasoning.
6. `plans/README.md`: the audit of 25 Nov (15 findings), with the plans that were executed.
7. `docs/SUBMISSION.md` and `docs/TESTING-WITH-PEOPLE.md` (from #33): the submission kit and a test with two people.

**For Claude:** read all of the above before changing anything. Facts in these files were checked against the code and GitHub when they were written. When one disagrees with the code, the code wins: say so in your pull request and fix the doc.

## 1. The product in 60 seconds

Hold the glasses' touchpad, say "a shopping list where I add things by voice and tick them off", release, and about 10 seconds later the app is on the glasses. The words go to our server, speech to text turns them into text, Claude writes the app as a JSON spec (data, never code), the server checks it against the glasses' limits and against untrue labels, and the glasses run it with our interpreter. The app is saved, can be changed by voice or by typing on the phone, and can send a Telegram message after a confirm tap. When a request is impossible ("show my next bus times"), it says why in one line and offers the closest app it can build.

## 2. Where things stand

**On `main`:** everything that was open on 25 Nov has merged. That is the walking skeleton, generation, speech to text, Spec v2, voice, the simulator harness, Telegram (with the optional relay), saved apps, run-time AI, Notion (append only), CI, the host restructure, the phone page (redesigned in #141), the spoken eval, the README for judges, the six contract pull requests (the five below and #114), and the card style, pixel digits and graphs for made apps (#132, #144, #148, #150). Two pull requests are open: #151 (the docs sync) and #153 (a small phone-summary fix: the phone page said "Tap: Nothing" for a list app although a tap on a row ticks it).

**Checks on `main` (29 Nov, 36e5fb9):** `npm run check` passes (shared 66, runtime 404, server 171 tests, 0 failed; 405 runtime tests on be74e32, after #153 added one), `npm run build -w runtime` builds, and `npm run host:check -w runtime` passes all 13 checks (start-up plus 12 steps) in the simulator.

### What is verified, and how

| Feature | How it was verified |
|---|---|
| Make an app by voice | Simulator, with speech from macOS voices played into a virtual microphone (BlackHole), local whisper.cpp, Claude through the CLI stand-in |
| Add to a list by voice, tick, reopen | Same |
| Change an app by voice | Same: "change the title to groceries" kept the ticked item |
| Backing out during "Making your app..." | Same: the late reply is dropped |
| Saved apps survive a restart; reload recovery | Simulator restarts and page reloads |
| Honest refusal with a closest app | Simulator and evals |
| Telegram first use: code on the glasses, pairing, then the send | **Live**, on Mike's phone, 25 Nov about 15:35. A later send went straight through (#50) |
| Telegram send, read, and a reminder with the app closed | **Live**, on Mike's phone, with a 1 minute reminder (#25, #48, #49) |
| Server lock | Live on a spare port: 401, 429, 403 for a foreign Host, 413, 400; the device survives restarts; one device cannot use another's Telegram pairing (#29) |
| Run-time AI (`ask_ai`) | Through the CLI stand-in, called directly (#28) |
| Phone page | Clicked through live on the old structure (#44). After the port (#47) and the fixes in #78: unit tests and a screenshot. A full click-through of the new page is still open |

### Not verified

- **Real G2 glasses: never.** Everything ran in the desktop simulator. In particular nobody knows whether "tap, then hold" opens the menu on real glasses without the tap reaching the app first (section 7).
- **The Anthropic API: never called.** No key exists on the build machine. Every generation and every timing went through the Claude Code CLI as a stand-in, which adds about 3 seconds of start-up per call. Prompt caching and `LLM_THINKING=off` are untested.
- **Groq speech to text: never called.** Only local whisper.cpp was used.
- **Notion: never called** (no token).
- **A real human voice:** the spoken tests used synthetic macOS voices.
- The packaged `.ehpk` and the iOS WebView.
- The phone page's buttons after the port (#47).

### The measurements

| Eval | Result | Where |
|---|---|---|
| 20-request tally, 2 runs each | 39 of 40 valid first time (27 Nov, after #114); 3 requests refused honestly in both runs; median 6.5 s | `server/eval/TALLY.md` |
| Edits ("change this app") | 8 of 8, median 5.8 s (27 Nov) | `server/eval/EDITS.md` |
| Spoken, small whisper model | 34 of 40 right, read by hand | `server/eval/SPOKEN.md` |
| Spoken, large whisper model | 39 of 40 | `server/eval/SPOKEN.md` |
| Spoken, large model plus the first #46 fixes | 36 of 40: the pretend app and untrue labels gone, but the model stopped asking clarifying questions | `server/eval/SPOKEN.md` |
| Spoken, large model on #46 at a538451 (asking restored) | See `server/eval/SPOKEN-READING.md` | `server/eval/SPOKEN.md` |
| Redraw in the simulator | Text-only update and rebuild both about 1 ms; a rebuild resets a list's selection | #32 |

The spoken eval merged in #52: `server/eval/spoken.ts`, `SPOKEN.md` (generated), `SPOKEN-READING.md` (read by hand), `results/spoken-*.json`.

## 3. The pull requests

All of them are merged. The five contract pull requests merged on 26 Nov in this order: #29, #50, #31, #75, #49. A sixth, #114, merged on 27 Nov. On 29 Nov nothing is open: #153 (a small phone-summary fix) and #151 (these docs) were the last to merge, and neither is a contract change.

| # | What it did | Contract |
|---|---|---|
| #29 | Server lock: device secret, CORS, Host check, daily caps, body cap, safe errors | yes |
| #50 | Telegram pairing at first use, on the glasses | yes |
| #31 | Validator: built-in page names, typed writes, connector text through `{item}` | yes |
| #75 | Removed `calendar.next` and `notion.read` from the contract (#58) | yes |
| #49 | Reminders through Telegram with the app closed (`telegram.remind`) | yes |

The follow-up in `server/src/llm.ts` (`PublicError(describeApiError(e), 503)`) and the `host:check` fixes (#74) are in.

## 4. Conflicts

Done. The conflicts of the merge train were resolved by keeping both sides, and none needed a product decision. Nothing is left to resolve.

## 5. What is left before Sunday, in priority order

Done since 25 Nov: the four contract reviews and merges (#31, #29, #49, #50), the `host:check` fixes (#74), the removal of `calendar.next` and `notion.read` (#75), the contract PR #114, the feature freeze, and the final check run of 29 Nov. What is left is Mike's: the video, making the repo public, and the DoraHacks submission. The items below that are still open are his too.

1. **An Anthropic API key** in `server/.env` (issue #69, a spending decision for Mike). Then rerun the tally with `LLM_DEBUG=1` to see the real speed and whether the cache is hit, and only then try `LLM_THINKING=off` against the same tally before trusting it. The pitch says "in seconds", and nobody has measured the real API yet.
2. **Speech to text for the demo:** a Groq key (`STT_API_KEY`), or local whisper.cpp with the **large-v3-turbo** model (the default since #73).
3. **The test with two people** (issue #70) in `docs/TESTING-WITH-PEOPLE.md`, then fix the points where both got stuck.
4. **Notion** (issue #57, Mike's): a token and one shared page, or cut the Notion shot from the video. Also a live Telegram send on the final build, on a network that reaches Telegram or through the relay.
5. **Click through the phone page** once on the merged code: Open, Rename, Delete, Change, and answering a question.
6. **Real glasses**, if anyone can borrow a pair: the menu gesture, the long-press guard, and `npm run measure:redraw -w runtime` over Bluetooth.
7. **A README pass** (issue #63): done on 29 Nov, the status line matches `main` at 36e5fb9. Mike reads it once more against the live page rules.
8. **Sunday:** freeze features at noon. Record the 3-minute video from the shot list in `docs/SUBMISSION.md` by 16:00, on a network that reaches Telegram or with the relay set (section 7). Check the repository for secrets, make it public, submit before 19:59 UK.

## 6. Setting up on a new machine

1. Node 24 (CI uses 24; `engines` says 20 or later). `npm install` at the root. The simulator comes with the dev dependencies: `npm run sim`.
2. Copy `.env.example` to `server/.env`. Names only here; never commit values.
   - `ANTHROPIC_API_KEY` for real generation. Without it, `LLM_PROVIDER=claude-cli` uses your own logged-in Claude Code CLI (development only), and with neither the server answers from a keyword stub.
   - `STT_API_KEY` for Groq speech to text. Or run whisper.cpp locally: `brew install whisper-cpp`, get a large-v3-turbo model file, start it with `WHISPER_MODEL=<path to the model> npm run stt:local` (the script defaults to a small model), then set `STT_API_KEY=local` and `STT_BASE_URL=http://127.0.0.1:8791/v1`.
   - `TELEGRAM_BOT_TOKEN`: the bot used so far is Mike's, and its token is only in his `server/.env`. Make your own bot with BotFather for testing, or get the token from Mike privately. Never put it in the repo.
   - `NOTION_TOKEN`, `NOTION_PAGE_ID`: `.env.example` lists the steps.
   - `ALLOWED_ORIGINS` must list every origin the app is served from (a phone on the LAN needs `http://<laptop-ip>:5173`). `ALLOWED_HOSTS` and `DAILY_CAP_*` are optional.
3. Run `npm run dev:server`, `npm run dev:runtime`, `npm run sim`. Hold the mouse button on the glasses to talk: the simulator uses your computer's microphone.
4. `server/data/` (devices, Telegram pairings, reminders) is created at run time and gitignored.
5. For the spoken eval on macOS: the BlackHole 2ch audio driver, `ffmpeg`, and the voices Daniel, Samantha, Karen, Moira and Rishi.

What exists only on Mike's machine, and is not needed: whisper.cpp servers on ports 8791 (small) and 8795 (large; the model file belongs to another app and was only read), preview stacks on 8787/5173 and 8887/5273, and scratch worktrees (`integration`, `preview`, `mergetest`) that are never pushed. Nobody should build on them.

## 7. Known problems and traps

- **`host:check` and the server lock.** Fixed in #74: it allows its page origin, accepts one re-registration 401, and deletes the app it makes. It passes all 13 checks.
- **If real glasses lag on demo day, turn the graphs down.** Scan a QR code with `?graphs=static` (no ring, no scoreboard, no draw-in; a lone number is still a tile) or `?graphs=off` (no tiles and no card style): `npx evenhub qr --url "http://<ip>:5173/?graphs=off"`. After 2 refused image writes in a row the tiles also give up by themselves and draw numbers as text. None of this was tried on real glasses.
- **The menu gesture on real glasses is unknown.** Apps say "Menu: tap, then hold". In the simulator the automation's tap ticked a list item and its long press did not open the menu; the simulator's own `context_menu` action does open it. Check on real glasses before the demo depends on it.
- **Telegram on a filtered network.** One network the team used intercepts `telegram.org` with its own TLS certificate, so the Bot API fails there. Set `TELEGRAM_RELAY_URL` and `TELEGRAM_RELAY_KEY` (a relay outside that network, `server/tools/telegram-relay.py`, decision D31), or use a phone hotspot. Do not work around it by trusting that certificate.
- **The simulator pauses timers** when its window is covered, so a countdown looks frozen. Keep it visible.
- **The simulator exited once** right after a Telegram pairing, with an empty log. Not seen again; cause unknown.
- **A list rebuild resets the selected row** (no SDK field keeps it). The text-only update path exists for that reason.
- **"Make me an app" is heard as "Make me a nap"** with the large model (accepted, D21).
- **"Remind me in 10 minutes"** was refused 2 times in 3 before #49; once it built a pasta timer that says to keep the app open. Since #49 it becomes a `telegram.remind` app.
- **A cleaning checklist with "a reset for next week"** gets both a reset menu item and an item called "Reset for next week". Cosmetic.
- **Telegram's terms** limit AI use of its data: text read from Telegram must never reach a model. The validator enforces it for generated apps; keep it that way in any new code.

## 8. Who did what

- **Mike** decided the product, the scope and the decisions marked "owner" in `docs/DECISIONS.md`, and tested Telegram live on his phone.
- **Mike's Claude sessions**, three of them in parallel, all pushing as `msimakhov-star`:
  - The main session: research, the plan, generation, Spec v2, voice, saved apps (#27), generation quality (#46), timeouts and caching (#42), speech-to-text cleaning (#41), CI (#39), and since the afternoon of 25 Nov the only one who merges.
  - The first fork: the repo and the walking skeleton, the simulator harness (#24), run-time AI (#28), the server lock (#29), Notion (#30), the redraw measurement (#32), the submission kit (#33), the env fix (#48), reminders (#49), Telegram pairing on the glasses (#50), and the live Telegram tests.
  - The second fork: the audit and the plans (#26), validator hardening (#31), the host restructure (#45), the phone page port (#47), the spoken eval (#52), and this handoff.
- **Your Claude**: speech to text (#20), the Telegram connector (#25), and the reviews of #19, #22, #23 and #24.

## 9. How to keep working together

- `CLAUDE.md` is the contract between the Claudes. Start every session with `git fetch` and a branch from `origin/main` (inside a worktree, `git checkout main` fails, so use `git switch -c <branch> origin/main`).
- Claim an issue before starting (`gh issue edit <n> --add-assignee @me`).
- One pull request per issue, labelled `runtime`, `server` or `shared`, plus `contract` when it changes `spec.ts` or an endpoint. A contract pull request waits for the other person's approval.
- Push after every commit. Once #39 is in, CI must be green before merging.
- Agree who merges from now on, and keep it to one person.
- A plan written for an agent to execute goes in `plans/` and is listed in `plans/README.md`.
- If something in this file turns out to be wrong, fix it here and say so on issue #51.
