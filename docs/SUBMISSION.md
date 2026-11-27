# Submission kit (drafts for issue #11)

Everything here is a draft. Nothing is submitted, uploaded or posted. The video, making the repo public and the DoraHacks submission stay with Mike.

Team: Mike (@msimakhov-star) and a teammate (@ksoc51221-dotcom).
Deadline: **Sun 29 Nov 2026, 19:59 UK time** (the page lists it as 2026/11/29 19:59 UTC, and 23:59 Dubai in its schedule; UK time is UTC in November).

Updated on 26 Nov 2026, about 01:00 UK.
- **Merged on `main`:** everything up to #53. That is one working build: generation, voice, saved apps, change by voice, the phone page, the Telegram send, the Notion append and run-time AI.
- **Open, not contract** (merged on approval or 2 hours after opening, as the repo rules allow): #72 page budget, #73 the large speech model by default, #74 host:check after the lock, #76 the heard check, #77 the README for judges.
- **Open contract PRs, waiting for the teammate's approval (#68):** #29 server lock, #31 validator hardening, #49 reminders, #50 Connect Telegram, #75 remove the dead connectors.
- Re-read this file against `gh pr list` on Sunday: several rows below change when those PRs merge.

## 1. Requirements

Source for every "live page" row: https://dorahacks.io/hackathon/even-realities/detail, read in a browser on 25 Nov 2026 (the Details tab only). Status: done, todo, or owner Mike.

| Requirement | Source | Status |
|---|---|---|
| Public GitHub, GitLab or Bitbucket link, with a README that explains setup. | Live page, "Submission requirements" and "What to submit" | README with setup exists on `main`. **Owner Mike:** make the repo public before submitting. |
| Demo video of up to 3 minutes, in the simulator or on G2. | Live page | **Owner Mike:** record and upload. Shot list in section 3. |
| Short description: the problem, who it is for, how it works, and the track. | Live page | Drafted in section 2. **Owner Mike:** paste. |
| Track: one main track. Ours is Track 4, AI Assistants & Work. A second track is allowed only if the app genuinely connects apps from several tracks. | Live page, "Tracks" | Main track: Track 4. Best Telegram is a separate special prize, not a track. **Owner Mike** decides in the form. |
| Best Telegram integration: "open to projects from any track: the best use of Telegram (accounts, bots, channels or Mini Apps) on G2". Prize $1,000. | Live page, "Tracks" and "Prizes" | The Telegram connector is merged (#25) and was used live on 25 Nov: a pairing, a send and a 1 minute reminder all reached Mike's phone. Two pieces wait for the teammate's approval: the reminder (#49) and the Connect Telegram screen on the glasses (#50, its pairing tested live with Mike's bot). See section 3, shot 6. |
| Deadline Sun 29 Nov 2026, 19:59 UTC. | Live page, timeline | todo, see section 5. |
| Teams of 1 to 4, one team per person, up to 2 projects per team. | Live page, "Rules" | done: one project, two people. |
| Build during the hackathon (23 to 29 Nov). Say in the README what existed before 23 Nov. | Live page, "Rules" | done: the first commit is dated 25 Nov, and the README says so and credits the MIT-licensed evenhub-templates. Re-check on Sunday that the README still says it. |
| Build the core integration on the apps listed in the track. Other tools (an LLM, speech to text) are allowed on top. | Live page, "Rules" | done: Claude is the core of Track 4. Telegram and Notion are merged (#25, #30). |
| Money safety, and never commit API keys or secrets. | Live page, "Rules" | done by design (no money features). Keys live in `server/.env`, which is gitignored. todo: grep the history for secrets before going public. |
| Respect the terms of the services you integrate, and the privacy of the people whose messages you show. | Live page, "Rules" | By design, text read from Telegram or Notion never reaches a model (a validator rule). The exact wording of Telegram's AI terms is UNVERIFIED. |
| Optional: up to 5 feature requests for the APIs used. | Live page, "What to submit" | Drafts in section 6. |
| Optional: a packaged `.ehpk` build. | Live page, "What to submit" | Optional, not built. |
| Optional: "How did you hear about this hackathon?" | Live page, "Prizes" | **Owner Mike:** his call. |
| AI-assisted coding is allowed if disclosed. | UNVERIFIED on the live page. The only source is the organizer's answer in the Q&A tab, as recorded in Mike's research note of 23 Nov 2026. | Disclosure is in the README and in section 2. |
| The fields and limits of the DoraHacks "Submit Build" form. | UNVERIFIED: the form needs a login. | **Owner Mike:** check the form, and trim section 2 if a limit is shorter. |

## 2. BUIDL text, ready to paste

Written in Mike's voice with the `write-like-mike-post` skill. Its voice gate passed (`check.py --mode post`: clean). Mike should still read it once and change any sentence he would not say.

Before pasting, check against `main` on Sunday:
- **"change any app by voice"**: true on `main` (#27 merged).
- **"a tap first" for Telegram**: needs the Telegram shot in section 3 to work on the final build.
- **The numbers**: they come from section 4, rows 2 and 3. If the tally is rerun, update "16 of 20" and "7 to 13 seconds".

**Title**

App Maker for Even G2

**One-line pitch**

Say a small everyday tool and it is on your glasses in seconds. Nothing to install, nothing to code, and it never does anything you did not confirm.

**Track**

Track 4, AI Assistants & Work (Claude at the core). Also entering Best Telegram integration.

**Description (about 200 words)**

Nowadays, a lot of people with smart glasses cannot make their own apps, because it needs code. App Maker for Even G2 is an app that makes apps for you.

You hold a long press and say something like "a 30 second rest timer". Around 7 to 13 seconds after you let go, the app is on your lens. Those times come from a stand-in for the AI service on a laptop.

First of all, it is honest. Out of 20 everyday requests, 16 became working apps, for example a shopping list you add to by voice and tick off. The rest, for example live bus times, got a short reason why not, and where possible the closest app it can build. You can also change any app by voice.

Second of all, it is safe. Claude never writes code here. It writes a short description of the app, a checker tests it against the G2 screen limits, and the glasses just read it. Therefore a generated app cannot break anything. Anything that sends a Telegram message asks for a tap first.

OcuClaw can also build apps, however it needs your own agent server. App Maker needs nothing like this.

Built with TypeScript, the Even Hub SDK, Claude, whisper and Telegram.

**AI-assisted disclosure**

We built this with Claude Code, as the hackathon rules allow when it is disclosed. Each of us worked with our own Claude, and they coordinated through the repo's CLAUDE.md, issues and pull request reviews. Claude also writes the apps at run time. Everything in the repo was written from 23 to 29 Nov 2026, and the starter patterns for the Even Hub SDK events come from the official MIT-licensed evenhub-templates.

## 3. Three-minute video shot list

This runs on `main`: `npm run dev:server` (port 8787), `npm run dev:runtime` (port 5173) and `npm run sim`. Shots 2, 3 and 5 and the one question were checked by voice on `main` on 25 Nov, 16:45 UK (build plan, "Seventh results").

Re-run it on the final `main` before recording. Simulator only, with captions, is accepted (organizer Q&A, per the 23 Nov research note). Never say "anything".

**Before recording**
- Delete the saved apps.
- Keep the simulator window uncovered: covered windows slow its timers.
- Record the Telegram shot on a network that reaches telegram.org, such as a phone hotspot. On a network with a content filter that intercepts telegram.org, every Telegram call fails.

| # | Time | Shot | What to do and say | Status on the combined build |
|---|---|---|---|---|
| 1 | 0:00 to 0:12 | Claim | A short walk outside, then the pitch line as a caption. | Mike films it. |
| 2 | 0:12 to 0:45 | Make an app by voice | Home reads "Hold and say the app you want. For example: "a 30 second rest timer"". Hold and say "give me a rest timer for thirty seconds between my sets". "Making your app..." shows what was heard and a tip about the menu. The timer counts down. | Built. Voice test: 8.7 s from release to app. |
| 3 | 0:45 to 1:15 | Shopping list by voice | Say "a shopping list where I add things by voice and tick them off". The app's own line says "Menu: tap, then hold". Add "oat milk" by voice from the menu, then tap to tick it. | Built. Voice test: 6.7 s, items kept after reopening. With #76 merged, the glasses first show "HEARD / Oat milk" for 2 seconds (a double tap says it again). |
| 4 | 1:15 to 1:35 | Change it by voice | Open the rest timer, tap then hold for its menu, choose "Change by voice" and say "make it forty five seconds". | Built (#27). Voice test: 10.3 s. Edits eval: see section 4. |
| 5 | 1:35 to 1:55 | Honest refusal | Say "show my next bus times". The glasses give a one-line reason, and when the model offers one, "Tap: use ... instead" opens the closest app. | Built. Refused in the tally. If #49 (reminders) is merged, do not use "remind me in 10 minutes" as the refusal: with #49 it builds a Telegram reminder. |
| 6 | 1:55 to 2:25 | Telegram send behind a confirm tap | Tap "Tell my group I'm late" in the example apps (it opens instantly). Tap, and the glasses ask "Send to Telegram?" with "Tap: yes    Swipe: cancel". Tap yes and show the message arriving on the phone. | The confirm screen is on `main`. The live send worked on 25 Nov. Needs, before recording: the bot token in `server/.env` and a pairing (see below). |
| 7 | 2:25 to 2:40 | Phone page | Show "My apps", the plain summary of the open app, and change it by typing in "Change this app". | On `main` (#47). |
| 8 | 2:40 to 2:52 | Safety in one line | Caption: "Claude never writes code here. Anything that sends asks for a tap first." | True on `main`. Add "and the server only answers to this app" only if #29 (server lock) is merged. |
| 9 | 2:52 to 3:00 | End | Double tap home. "Tap: my apps (n)" shows the apps just made. Pitch line. | Built. |

**Pairing Telegram for shot 6.** What works depends on whether #29 (server lock) and #50 (Connect Telegram) are merged. They go together: with #29 alone, nothing on the glasses can pair.
- **With #29 and #50 merged (the plan):** the first send shows "CONNECT TELEGRAM" with a short code on the glasses and on the phone page. Send the code to the bot from the phone, and the send goes through by itself. This can be part of shot 6: pairing at first use, with no setup step.
- **Without #29 (`main` as of 26 Nov):** the server accepts a device id in the request, so pair once from a terminal:

  ```bash
  curl -s -X POST -H 'Content-Type: application/json' -d '{"deviceId":"demo"}' http://localhost:8787/telegram/pair
  ```

  Send the code it returns to the bot. A send from the glasses then uses that only pairing.

**Shots to cut first if time runs short:** 7, then 4.

## 4. What works and what is not verified

Numbers are from the repo or from the build plan, each with its source.

| Item | Status | Source |
|---|---|---|
| Spec, validator and the glasses runtime | Works in the Even Hub simulator | `npm run check`, and `npm run sim:check -w runtime` (renders and drives every valid spec). Re-run before submitting. |
| Generation from a request | 20 everyday requests, run twice each: 39 of 40 runs valid at the first answer, 1 valid after a repair round (bus times, run 2: the refusal reason was over one line), 0 failed. 3 requests refused honestly in both runs (bus times, snake, receipt photo); "remind me in 10 minutes" builds an app, since #49. 3 first answers had an on-screen lie, all 3 repaired clean, 0 left in a final app. 13 of 14 apps with a menu say how to open it. Median 7.6 s. The tally lists why each first answer was sent back. | `server/eval/TALLY.md` from the #83 branch, 27 Nov, after the second review fixes on #94. Run through the Claude Code command line as a stand-in for the API, so the seconds include its start-up. |
| Changing an app by request | 7 of 8 change cases pass in the committed run, including one honest refusal (count with the camera), with no repair round. Over four runs on 27 Nov the results were 6, 8, 8 and 7 of 8: the misses in the 6 of 8 run were model answers, not parsing ("count down from 20" kept the old count, "serve with black pepper" left out the word pepper). Median 5.6 s. | `server/eval/EDITS.md` from the #83 branch, 27 Nov, same stand-in. |
| The whole app by voice | 6 spoken journeys in 4 accents: push-up counter (6.7 s from release to app), shopping list (6.7 s), rest timer (8.7 s), change to 45 seconds (10.3 s), a reminder refused with a 10 minute timer offered (13.4 s), "something for the gym" gave a gym checklist (12.4 s). Backing out during "Making your app..." stays home. | Mike's build plan, "Sixth results", 25 Nov 15:00. Large speech model, computer voices, the same stand-in. |
| Spoken requests, from audio to app | 40 messy spoken requests (computer voices in several accents, ten of them with background noise): 39 of 40 right, the same as the last run. The only miss is speech to text: "Make me an app" was heard as "Make me a nap". Speech to text median 1.4 s, generation median 6.8 s (8.8 s in the last run), 5 of 40 over 12 s (13 before). | `server/eval/SPOKEN.md`, run `main-26nov` on `main` (9bbb4b4), 26 Nov. Local whisper large-v3-turbo, the same stand-in. |
| Example apps | Open with no model call | The six example requests are answered from the hand-written examples (#46). The build plan measured 0.06 s. |
| Real API speed | Not verified | No `ANTHROPIC_API_KEY` yet. Every time above went through the stand-in. |
| Telegram | Works live | 25 Nov, on a phone hotspot, with Mike's bot: pairing, a send and a 1 minute reminder all reached his phone. The send is on `main` (#25). The reminder (#49) and the Connect Telegram screen (#50) are open contract PRs. |
| Notion | Not verified live | Merged (#30), tested with a fake `fetch` only. Needs `NOTION_TOKEN` and `NOTION_PAGE_ID` (#57). |
| Server lock | In open PR #29 | Tested live on a spare port (401, 429, the Host check, a device that cannot use another's Telegram pairing). Needs the teammate's approval. |
| Real G2 glasses, Bluetooth timing, the iOS WebView | Not verified | Never run on a device. The hackathon accepts a simulator-only demo. |
| Deliberately not built | n/a | Generated code, an AI-driven page, images, real-time games, a hosted public backend. |

## 5. Checklist before Sun 29 Nov 2026, 19:59 UK

| When (UK) | Owner | Task |
|---|---|---|
| Done 25 Nov | Mike | Telegram bot created, and its token is in `server/.env`. |
| By Sat 28 Nov evening | Mike | Create a Notion integration, share one page with it, and set `NOTION_TOKEN` and `NOTION_PAGE_ID` in `server/.env` (never committed). Only needed if the Notion shot is kept. |
| By Sat 28 Nov | Mike and teammate | The teammate approves or rejects the contract PRs #29, #31, #49, #50 and #75 (#68). #29 and #50 go together (section 3, shot 6). |
| By Sat 28 Nov | Mike | Two people who do not code try the app, 10 minutes each, with `docs/TESTING-WITH-PEOPLE.md`. Fix where both got stuck. |
| Sun 29 Nov, 12:00 | Both | Feature freeze. No new features after noon (docs/PLAN.md). |
| Sun 12:00 to 13:00 | Claude | Re-run `npm run check` and `npm run sim:check -w runtime` on the final `main`, and report the output. |
| Sun 13:00 | Claude | Update sections 3 and 4 of this file to the merged state, and drop anything in section 2 that is no longer true. |
| Sun by 16:00 | Mike | Record the video (3 minutes at most) on a network that reaches Telegram, using the shot list. Captions are fine. |
| Sun 16:00 to 17:00 | Mike | Check the README against the live page rules: setup, track, the AI-assisted disclosure, and what existed before 23 Nov. Grep the history for keys. |
| Sun by 17:30 | Mike | Make the repo public. |
| Sun by 18:00 | Mike | Submit on DoraHacks under his own account: link, video, description, track, and the Best Telegram entry. Check the form's limits. |
| Sun 18:00 to 19:59 | Mike | Buffer. Open the public repo logged out, and play the video link, to check both work. Do not submit in the last 30 minutes. |

## 6. Optional: feature requests for the APIs (draft, up to 5)

All five come from `CLAUDE.md` ("gestures seen in the simulator") and the Even Hub limits, not from real glasses.

1. A tap currently arrives with no `eventType` (CLICK is 0 and gets dropped). Please document it or send an explicit value.
2. A list rebuild puts the selection back on the first row, and the SDK has no field to keep the selected row.
3. The simulator page reports itself as hidden, and its timers slow down or stop when the window is covered, so countdowns look frozen.
4. A way to run a short timer or a local notification while the app is closed (nothing can remind the wearer today).
5. Speech to text on the glasses or in the Even Realities app, so a developer does not need their own speech server.
