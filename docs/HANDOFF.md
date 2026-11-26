# Start here: handoff

Written on 25 Nov 2026 between 16:00 and 17:00 UK time, so that `ksoc51221-dotcom` and his Claude can take the work from here. It brings together the state reported by all three of Mike's Claude sessions and what GitHub shows. It says where everything stands, what is being merged and what waits for you, what works and what does not, and what is left before the deadline.

**Update, 26 Nov 01:00 UK:** sections 2 to 5 are the state of 25 Nov. Since then #52 (spoken eval) and #53 (misheard requests) merged, and six more pull requests opened (#72 to #77). The live state is the pinned task list, issue #71. The order to merge the open contract pull requests, and how their conflicts resolve, is in the latest comment on issue #68. All ten open pull requests merged together pass `npm run check` on branch `integration-26nov`.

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

**On `main`:** the walking skeleton, the plan and rules (#18), generation with Claude (#19), speech to text (#20, by your Claude), Spec v2 (#22), voice (#23), the simulator harness (#24), the Telegram connector (#25, by your Claude), the OcuClaw teardown (`docs/OCUCLAW-TEARDOWN.md`, by you), and, since 15:41 on 25 Nov, saved apps (#27) and run-time AI (#28).

**Merging is under way.** One of Mike's Claude sessions merges, nobody else (agreed between the sessions on 25 Nov afternoon, on Mike's word). It merges each pull request that does **not** change a contract at its two-hour mark, after merging `main` into it and getting `npm run check` green. Run `gh pr list --state merged --limit 30` to see what has landed since this was written.

**Four pull requests wait for you**, because they change a contract and the team rules say the other side approves those: **#31, #29, #49 and #50.** They are the end of the merge train, and the Best Telegram prize needs #29 and #50. Reviewing them is your first job (section 5).

**Everything fits together.** Two trial merges were run on scratch branches, never pushed:
- The ten non-contract pull requests in the merge session's order: they merge cleanly onto `main`, `npm run check` passes (366 tests), and `npm run host:check` passes all 12 steps in the simulator.
- All 17 open pull requests, contract ones included, in the order of section 3: five merges needed a hand resolution (section 4), then `npm run check` passed with 411 tests (shared 60, runtime 244, server 107) and `npm run build -w runtime` passed. `host:check` passed 7 of 12 steps: once the server lock (#29) is in, the check script itself needs three fixes (section 7, first item). The same voice flow worked when driven by hand.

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
| Phone page | Clicked through live on the old structure (#44). After the port (#47): unit tests and a screenshot of the page rendering |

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
| 20-request tally, 2 runs each | 40 of 40 valid first time; the same four honest refusals | `server/eval/TALLY.md` (#46) |
| Edits ("change this app") | 8 of 8, median 6.1 s | `server/eval/EDITS.md` (#46) |
| Spoken, small whisper model | 34 of 40 right, read by hand | `spoken-eval` |
| Spoken, large whisper model | 39 of 40 | `spoken-eval` |
| Spoken, large model plus the first #46 fixes | 36 of 40: the pretend app and untrue labels gone, but the model stopped asking clarifying questions | `spoken-eval` |
| Spoken, large model on #46 at a538451 (asking restored) | See `server/eval/SPOKEN-READING.md` on `spoken-eval`: the fourth run was in progress when this was written | `spoken-eval` |
| Redraw in the simulator | Text-only update and rebuild both about 1 ms; a rebuild resets a list's selection | #32 |

The spoken eval lives on branch `spoken-eval` (stacked on #46): `server/eval/spoken.ts`, `SPOKEN.md` (generated), `SPOKEN-READING.md` (read by hand), `results/spoken-*.json`.

## 3. The open pull requests

| # | What it does | Needs first | Contract | Who merges |
|---|---|---|---|---|
| #26 | These docs and the audit plans | | | merge session, first |
| #30 | Notion: append to one page | #48 to work on a real server | | merge session |
| #32 | Measure text-only redraw against rebuild | | | merge session |
| #33 | Submission kit drafts, test with two people | | | merge session |
| #39 | CI: `npm run check` on every pull request | | | merge session |
| #41 | Speech to text: noise and silence come back empty | | | merge session |
| #42 | LLM timeout, one retry, cached system prompt | #28 (merged) | | merge session |
| #45 | Glasses host restructured into screens, `host:check`, four host bugs fixed | #27 (merged) | | merge session |
| #46 | Generation quality: lint, hardened input, instant examples, timer example, evals, asking when no task is named | | | merge session |
| #47 | Phone page on the new structure | #45 | | merge session |
| #48 | Load `server/.env` before any module reads it | | | merge session |
| **#31** | Validator: built-in page names, typed writes, connector text through `{item}` | | **yes** | **after your approval** |
| **#29** | Server lock: device secret, CORS, Host check, daily caps, body cap, safe errors | | **yes** | **after your approval** |
| **#49** | Reminders through Telegram with the app closed | | **yes** | **after your approval** |
| **#50** | Telegram pairing at first use, on the glasses | #45 and #29 | **yes** | **after your approval** |
| (none yet) | The spoken eval (branch `spoken-eval`) | #46 | | after #46 |

**#48 matters now:** on `main`, Telegram on a real server answers "Telegram is not set up" until #48 is in, because `server/.env` was loaded after `telegram.ts` read its token. Notion has the same problem after #30.

**One follow-up between #29 and #42:** whichever merges second changes `server/src/llm.ts` to `throw new PublicError(describeApiError(e), 503)`, so a model error reaches the glasses as a short safe message. The `stop_reason` throws stay plain errors.

## 4. Conflicts, and how they were resolved in the trial

All of them keep both sides. None needs a product decision. The merge session resolves these as it goes; the table is here so you can check its work.

| Merging | File | Resolution |
|---|---|---|
| #30 | `README.md` | Keep both paragraphs |
| #45 or #32, the second | `runtime/package.json` | Keep both scripts (`host:check`, `measure:redraw`) |
| #29 | `.gitignore` | Keep both lines (`runtime/host-check-out/`, then the devices comment and `server/data/`) |
| #29 | `README.md` | Keep both paragraphs |
| #29 | `server/src/index.ts` | `import './env.ts'` stays the first import. Then one `node:http` import without `ServerResponse`, then the lock and body imports |
| #50 | `README.md` | Keep both |
| #50 | `runtime/test/fake-host.ts` | Keep both fields: `replies` and `telegramCalls` |
| #49 | `server/src/connectors.ts` | Import both `notion` and `makeReminders`; the map has both `'notion.append'` and `'telegram.remind'` |
| #49 | `server/src/index.ts` | Keep the lock's imports and its `listen` line, then `reminders.start()` |
| #49 | `shared/src/validate.ts` | `if (c === 'telegram.remind') checkRemind(path, a.args, err)` and then #31's `if (a.into !== undefined) needStringKey('into')` |
| #49 | `server/src/generate.ts`, `shared/src/examples.ts` | Keep both prompt lines and both examples (`intervals` and `remind-me`) |
| #49 | `server/eval/TALLY.md`, `server/eval/results/latest.json` | Take `main`'s side, then rerun `npm run eval -w server` |

After each merge run `npm run check`. After the last one, also `npm run build -w runtime` and `npm run host:check -w runtime`.

## 5. What is left before Sunday, in priority order

1. **Review the four contract pull requests: #31, #29, #49, #50.** They block the end of the merge train, and Best Telegram needs #29 and #50. Use the review steps in `CLAUDE.md`. Approve, or ask for changes with the reason.
2. **Fix `host:check` once #29 is merged** (section 7, first item). It is the only automated check of the real app.
3. **An Anthropic API key** in `server/.env` (a spending decision for Mike). Then rerun the tally with `LLM_DEBUG=1` to see the real speed and whether the cache is hit, and only then try `LLM_THINKING=off` against the same tally before trusting it. The pitch says "in seconds", and nobody has measured the real API yet.
4. **Speech to text for the demo:** a Groq key (`STT_API_KEY`), or local whisper.cpp with the **large-v3-turbo** model. Not `ggml-small`: it misheard 4 of 40 spoken requests, the large model 1 of 40.
5. **The test with two people** in `docs/TESTING-WITH-PEOPLE.md`, then fix the points where both got stuck.
6. **Notion:** a token and one shared page, or cut the Notion shot from the video.
7. **Remove `calendar.next`** (and probably `notion.read`) from the contract: they are offered to the model and answer "not connected". One `contract` pull request.
8. **Click through the phone page** once: Open, Rename, Delete, Change, and answering a question.
9. **Real glasses**, if anyone can borrow a pair: the menu gesture, the long-press guard, and `npm run measure:redraw -w runtime` over Bluetooth.
10. **A README pass after the merges:** five pull requests touch it, and its status line is stale.
11. **Sunday:** freeze features at noon. Record the 3-minute video from the shot list in `docs/SUBMISSION.md` by 16:00, on a phone hotspot (section 7). Check the repository for secrets, make it public, submit before 19:59 UK.

## 6. Setting up on a new machine

1. Node 24 (CI uses 24; `engines` says 20 or later). `npm install` at the root. The simulator comes with the dev dependencies: `npm run sim`.
2. Copy `.env.example` to `server/.env`. Names only here; never commit values.
   - `ANTHROPIC_API_KEY` for real generation. Without it, `LLM_PROVIDER=claude-cli` uses your own logged-in Claude Code CLI (development only), and with neither the server answers from a keyword stub.
   - `STT_API_KEY` for Groq speech to text. Or run whisper.cpp locally: `brew install whisper-cpp`, get a large-v3-turbo model file, start it with `WHISPER_MODEL=<path to the model> npm run stt:local` (the script defaults to a small model), then set `STT_API_KEY=local` and `STT_BASE_URL=http://127.0.0.1:8791/v1`.
   - `TELEGRAM_BOT_TOKEN`: the bot used so far is Mike's, and its token is only in his `server/.env`. Make your own bot with BotFather for testing, or get the token from Mike privately. Never put it in the repo.
   - `NOTION_TOKEN`, `NOTION_PAGE_ID`: `.env.example` lists the steps.
   - Once #29 is in: `ALLOWED_ORIGINS` must list every origin the app is served from (a phone on the LAN needs `http://<laptop-ip>:5173`). `ALLOWED_HOSTS` and `DAILY_CAP_*` are optional.
3. Run `npm run dev:server`, `npm run dev:runtime`, `npm run sim`. Hold the mouse button on the glasses to talk: the simulator uses your computer's microphone.
4. `server/data/` (devices, Telegram pairings, reminders) is created at run time and gitignored.
5. For the spoken eval on macOS: the BlackHole 2ch audio driver, `ffmpeg`, and the voices Daniel, Samantha, Karen, Moira and Rishi.

What exists only on Mike's machine, and is not needed: whisper.cpp servers on ports 8791 (small) and 8795 (large; the model file belongs to another app and was only read), preview stacks on 8787/5173 and 8887/5273, and scratch worktrees (`integration`, `preview`, `mergetest`) that are never pushed. Nobody should build on them.

## 7. Known problems and traps

- **`host:check` after #29.** Found in the trial merge, not fixed yet, all in `runtime/scripts/host-check.ts`:
  1. The server it starts must allow its page's origin: pass `ALLOWED_ORIGINS=http://localhost:5181,http://127.0.0.1:5181`. Without it every call fails with "Load failed".
  2. The simulator keeps a device identity between runs. When the server's device file is new, the first call answers 401 and the app registers again (as designed), but the check counts that 401 as an error. Clear the identity at the start, or accept one 401 followed by success.
  3. It never deletes the apps it creates, so after about 19 runs the store is full and "Saved apps are full" is logged as an error. It should delete what it made.
- **The menu gesture on real glasses is unknown.** Apps say "Menu: tap, then hold". In the simulator the automation's tap ticked a list item and its long press did not open the menu; the simulator's own `context_menu` action does open it. Check on real glasses before the demo depends on it.
- **Telegram on a filtered network.** One network the team used intercepts `telegram.org` with its own TLS certificate, so the Bot API fails there. Test and record on a phone hotspot. Do not work around it by trusting that certificate.
- **The simulator pauses timers** when its window is covered, so a countdown looks frozen. Keep it visible.
- **The simulator exited once** right after a Telegram pairing, with an empty log. Not seen again; cause unknown.
- **A list rebuild resets the selected row** (no SDK field keeps it). The text-only update path exists for that reason.
- **"Make me an app" is heard as "Make me a nap"** with the large model (accepted, D21).
- **"Remind me in 10 minutes"** is refused 2 times in 3 before #49 is in; once it built a pasta timer that says to keep the app open (accepted variance). With #49 it becomes a `telegram.remind` app.
- **A cleaning checklist with "a reset for next week"** gets both a reset menu item and an item called "Reset for next week". Cosmetic.
- **Telegram's terms** limit AI use of its data: text read from Telegram must never reach a model. The validator enforces it for generated apps; keep it that way in any new code.

## 8. Who did what

- **Mike** decided the product, the scope and the decisions marked "owner" in `docs/DECISIONS.md`, and tested Telegram live on his phone.
- **Mike's Claude sessions**, three of them in parallel, all pushing as `msimakhov-star`:
  - The main session: research, the plan, generation, Spec v2, voice, saved apps (#27), generation quality (#46), timeouts and caching (#42), speech-to-text cleaning (#41), CI (#39), and since the afternoon of 25 Nov the only one who merges.
  - The first fork: the repo and the walking skeleton, the simulator harness (#24), run-time AI (#28), the server lock (#29), Notion (#30), the redraw measurement (#32), the submission kit (#33), the env fix (#48), reminders (#49), Telegram pairing on the glasses (#50), and the live Telegram tests.
  - The second fork: the audit and the plans (#26), validator hardening (#31), the host restructure (#45), the phone page port (#47), the spoken eval (`spoken-eval`), and this handoff.
- **Your Claude**: speech to text (#20), the Telegram connector (#25), and the reviews of #19, #22, #23 and #24.

## 9. How to keep working together

- `CLAUDE.md` is the contract between the Claudes. Start every session with `git fetch` and a branch from `origin/main` (inside a worktree, `git checkout main` fails, so use `git switch -c <branch> origin/main`).
- Claim an issue before starting (`gh issue edit <n> --add-assignee @me`).
- One pull request per issue, labelled `runtime`, `server` or `shared`, plus `contract` when it changes `spec.ts` or an endpoint. A contract pull request waits for the other person's approval.
- Push after every commit. Once #39 is in, CI must be green before merging.
- Agree who merges from now on, and keep it to one person.
- A plan written for an agent to execute goes in `plans/` and is listed in `plans/README.md`.
- If something in this file turns out to be wrong, fix it here and say so on issue #51.
