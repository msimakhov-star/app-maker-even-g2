# Submission kit (drafts for issue #11)

Everything here is a draft. Nothing is submitted, uploaded or posted. The video, making the repo public and the DoraHacks submission stay with Mike.

Team: Mike (@msimakhov-star) and a teammate (@ksoc51221-dotcom).
Deadline: **Sun 29 Nov 2026, 19:59 UK time** (the page lists it as 2026/11/29 19:59 UTC, and 23:59 Dubai in its schedule; UK time is UTC in November).

Updated on 29 Nov 2026 against `main` (last commit read: 36e5fb9, the merge of #150).
- **Merged on `main`:** everything up to that commit. That includes the contract pull requests #29 (server lock), #31 (validator hardening), #49 (reminders with the app closed), #50 (Connect Telegram at first use) and #75 (the dead connectors removed), merged on 26 Nov, and #114 (the validator rejects a send or save without text, and a reminder with non-number minutes), merged on 27 Nov. It also includes #72 (page budget), #73 (large speech model by default), #74 (host:check after the lock), #76 (the heard check), #77 (README for judges), #86 (Telegram bot commands), #94 to #97 (first-time validity, card screens), #105 to #107 and #110 (Node 20.12, request edge, atomic state files, connector table), #111 to #113 and #119 to #122 (phone label, slow-send state, one model time budget, test timers, saved apps, late actions, confirm taps), #127 to #130 and #135 to #137 (change-by-voice notice, send hints, list border, the server found on the host that served the page, the Mac's `.local` name, a prompt of app words with every recording, notes on the simulator). Since 27 Nov afternoon: #132 (a lone number in a made app draws as big pixel digits), #139 (Telegram through an optional relay on a network that intercepts telegram.org, decision D31), #140 and #142 (eval reruns), #141 (phone page redesign with a live glasses lens), #144 (made apps draw in the card style automatically: dim title, big number, body, gesture line; runtime only, no app-format change), #146 (a failed app request shows plain words on the glasses, not server error text), #148 (big numbers are smaller pixel digits, at most 35 px tall) and #150 (auto graphs: a ring for a countdown, a scoreboard for a plain two-score line, a draw-in animation, and the `?graphs=` switch).
- **Open on 29 Nov:** nothing. The last merges were #153 (the phone page said "Tap: Nothing" for a list app although a tap on a row ticks it; phone summary text only) and #151 (these docs). The index of plans is `plans/README.md`, section "26 to 27 Nov audit".
- **Checked on 29 Nov on 36e5fb9:** `npm run check` passes with 66 (shared), 404 (runtime) and 171 (server) tests, 0 failed (405 runtime tests on be74e32, after #153 added one). `npm run build -w runtime` builds. `npm run host:check -w runtime` passes all 13 checks (start-up plus 12 steps) in the simulator, and `npm run sim:check -w runtime` passes (41 specs rendered and driven). The evals were not rerun on 29 Nov: section 4 cites the runs of 27 Nov.

## 1. Requirements

Source for every "live page" row: https://dorahacks.io/hackathon/even-realities/detail, read in a browser on 25 Nov 2026 (the Details tab only). Status: done, todo, or owner Mike.

| Requirement | Source | Status |
|---|---|---|
| Public GitHub, GitLab or Bitbucket link, with a README that explains setup. | Live page, "Submission requirements" and "What to submit" | README with setup exists on `main`. **Owner Mike:** make the repo public before submitting. |
| Demo video of up to 3 minutes, in the simulator or on G2. | Live page | **Owner Mike:** record and upload. Shot list in section 3. |
| Short description: the problem, who it is for, how it works, and the track. | Live page | Drafted in section 2. **Owner Mike:** paste. |
| Track: one main track. Ours is Track 4, AI Assistants & Work. A second track is allowed only if the app genuinely connects apps from several tracks. | Live page, "Tracks" | Main track: Track 4. Best Telegram is a separate special prize, not a track. **Owner Mike** decides in the form. |
| Best Telegram integration: "open to projects from any track: the best use of Telegram (accounts, bots, channels or Mini Apps) on G2". Prize $1,000. | Live page, "Tracks" and "Prizes" | The Telegram connector (#25), the reminder (#49) and the Connect Telegram screen on the glasses (#50) are all merged. On 25 Nov a pairing, a send and a 1 minute reminder reached Mike's phone, and the first-use pairing screen was completed live at 15:35 (comments on PR #50). The bot also answers `/help`, `/reminders`, `/cancel` and `/unpair` (#86). See section 3, shot 6. |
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
- **"a tap first" for Telegram**: needs the Telegram shot in section 3 to work on the final build (the confirm tap and pairing are merged).
- **The numbers**: they come from section 4 and `server/eval/TALLY.md` (run on 27 Nov, after #114). They match it as of 29 Nov. If the tally is rerun, update the counts and the median in the description.

**Title**

App Maker for Even G2

**One-line pitch**

Say a small everyday tool and it is on your glasses in seconds. Nothing to install, nothing to code, and it never does anything you did not confirm.

**Track**

Track 4, AI Assistants & Work (Claude at the core). Also entering Best Telegram integration.

**Description (about 200 words)**

Nowadays, a lot of people with smart glasses cannot make their own apps, because it needs code. App Maker for Even G2 is an app that makes apps for you.

You hold a long press and say something like "a 30 second rest timer". About 6 seconds after you let go (median 6.5 s over 40 runs, `server/eval/TALLY.md`, 27 Nov), the app is on your lens. That time comes from a stand-in for the AI service on a laptop, so the real service is not measured.

First of all, it is honest. We ran 20 everyday requests twice each. 16 became working apps in both runs, for example a shopping list you add to by voice and tick off, and one more in one of its two runs. Three (live bus times, snake, a receipt photo) got a short reason why not both times, and where possible the closest app it can build. 39 of the 40 runs were valid at the first answer. You can also change any app by voice.

Second of all, it is safe. Claude never writes code here. It writes a short description of the app, a checker tests it against the G2 screen limits, and the glasses just read it. Therefore a generated app cannot break anything. Anything that sends a Telegram message asks for a tap first.

OcuClaw can also build apps, however it needs your own agent server. App Maker needs nothing like this.

Built with TypeScript, the Even Hub SDK, Claude, whisper and Telegram.

**AI-assisted disclosure**

We built this with Claude Code, as the hackathon rules allow when it is disclosed. Each of us worked with our own Claude, and they coordinated through the repo's CLAUDE.md, issues and pull request reviews. Claude also writes the apps at run time. Everything in the repo was written from 23 to 29 Nov 2026, and the starter patterns for the Even Hub SDK events come from the official MIT-licensed evenhub-templates.

## 3. Three-minute video shot list

This runs on `main` at 36e5fb9 (29 Nov): `npm run dev:server` (port 8787), `npm run dev:runtime` (port 5173) and `npm run sim`. Shots 2, 3 and 5 and the one question were checked by voice on `main` on 25 Nov, 16:45 UK (build plan, "Seventh results"). Since then made apps draw in the card style (a dim title, the body, a faint gesture line at the bottom), a lone number such as a count draws as big pixel digits (at most 35 px tall), a countdown's number is drawn inside a ring that empties as the time runs out (one image write a second; not measured on real glasses), a score line of the form `name {a} - {b} name` (two different number keys that both start at 0 and both go up with an `add`) is drawn as a scoreboard (other score lines stay text), a new tile draws in over three frames, and a failed request shows one plain sentence on the glasses instead of the server's words. The page URL can turn the graphs down: `?graphs=static` (no ring, no scoreboard, no draw-in; a lone number is still a tile) or `?graphs=off` (no tiles and no card style: made apps draw as before #132), for example `npx evenhub qr --url "http://<ip>:5173/?graphs=off"`. After 2 refused image writes in a row the tiles give up and numbers are drawn as text for good. The screens in shots 2 to 6 may therefore look different from the 25 Nov check: look again before recording.

Re-run it on the final `main` before recording. Simulator only, with captions, is accepted (organizer Q&A, per the 23 Nov research note). Never say "anything".

**Voice run of 29 Nov on 36e5fb9, after #150** (simulator, a computer voice through the virtual microphone, local whisper, the same stand-in): the rest timer was on the lens 7.4 s after release and its ring counted down, the shopping list after 7.9 s, "oat milk" was added by voice and ticked with a tap, "make it forty five seconds" changed the timer in 7.0 s, "keep score for a table tennis game between me and Sam" gave an app in 9.9 s (its score line stayed text, so not every score app gets the scoreboard), and "show my next bus times" was refused after 13.8 s with one plain reason. The Telegram example reached "Send to Telegram?" and a swipe cancelled it; nothing was sent. An earlier run the same day on 9f756f6 gave 6.6 s, 8.4 s, 8.0 s and 10.7 s for the timer, the list, the change and the refusal. The very first request of the day took 20.6 s, because the speech model and the stand-in had been idle for two days: make one request before recording. When the Mac is locked or the simulator window is covered, the simulator stops a page's timers about 3 seconds after the last input (seen with and without the ring).

A captioned take was cut from the second run: 2 minutes 47 seconds, no narration, every wait in real time. One short clip (the tick with the phone page beside it) comes from the earlier run. It does not show a message arriving on a phone.

**Before recording**
- Delete the saved apps.
- Keep the simulator window uncovered: covered windows slow its timers.
- Record the Telegram shot on a network that reaches telegram.org, or set `TELEGRAM_RELAY_URL` and `TELEGRAM_RELAY_KEY` first (decision D31). On a network with a content filter that intercepts telegram.org and no relay, every Telegram call fails.

| # | Time | Shot | What to do and say | Status on the combined build |
|---|---|---|---|---|
| 1 | 0:00 to 0:12 | Claim | A short walk outside, then the pitch line as a caption. | Mike films it. |
| 2 | 0:12 to 0:45 | Make an app by voice | Home reads "Hold and say the app you want. For example: "a 30 second rest timer"". Hold and say "give me a rest timer for thirty seconds between my sets". "Making your app..." shows what was heard and a tip about the menu. The timer counts down. | Built. Voice test of 25 Nov: 8.7 s from release to app; 7.4 s on 29 Nov on 36e5fb9. The app draws in the card style and the timer draws a ring that empties. |
| 3 | 0:45 to 1:15 | Shopping list by voice | Say "a shopping list where I add things by voice and tick them off". The app's own line says "Menu: tap, then hold". Add "oat milk" by voice from the menu, then tap to tick it. | Built. Voice test of 25 Nov: 6.7 s, items kept after reopening. With #76 merged, the glasses first show "HEARD / Oat milk" for 2 seconds (a double tap says it again). |
| 4 | 1:15 to 1:35 | Change it by voice | Open the rest timer, tap then hold for its menu, choose "Change by voice" and say "make it forty five seconds". | Built (#27). Voice test of 25 Nov: 10.3 s; 7.0 s on 29 Nov on 36e5fb9. The timer's ring follows the new length. Edits eval: see section 4. |
| 5 | 1:35 to 1:55 | Honest refusal | Say "show my next bus times". The glasses give a one-line reason, and when the model offers one, "Tap: use ... instead" opens the closest app. | Built. Refused in the tally. If the request itself fails, the glasses now show one plain sentence (#146). Do not use "remind me in 10 minutes" as the refusal: since #49 (merged) it builds a Telegram reminder. |
| 6 | 1:55 to 2:25 | Telegram send behind a confirm tap | Tap "Tell my group I'm late" in the example apps (it opens instantly). Tap, and the glasses ask "Send to Telegram?" with "Tap: yes    Swipe: cancel". Tap yes and show the message arriving on the phone. | The confirm screen is on `main`. The live send worked on 25 Nov, and Telegram can go through the relay on a filtered network (#139, not tried live on 29 Nov). Needs, before recording: the bot token in `server/.env` (pairing is below). |
| 7 | 2:25 to 2:40 | Phone page | Show "My apps", the plain summary of the open app, and change it by typing in "Change this app". | On `main` (#47), redesigned with a live glasses lens in #141. |
| 8 | 2:40 to 2:52 | Safety in one line | Caption: "Claude never writes code here. Anything that sends asks for a tap first." | True on `main`. The server lock (#29) is merged, so "the server only answers registered devices" is true too. |
| 9 | 2:52 to 3:00 | End | Double tap home. "Tap: my apps (n)" shows the apps just made. Pitch line. | Built. |

**Pairing Telegram for shot 6.** Pairing happens at first use, with no setup step (#29 and #50 are merged). The first send shows "CONNECT TELEGRAM" with a short code on the glasses and on the phone page. Send the code to the bot from the phone, and the send goes through by itself, so pairing can be part of shot 6. This ran live on 25 Nov at 15:35 (comments on PR #50). The simulator keeps its device identity between runs, so a second send there needs no pairing: to show pairing again, say `/unpair` to the bot first. Not verified: the `/unpair` step on the recorded build.

**Shots to cut first if time runs short:** 7, then 4.

## 4. What works and what is not verified

Numbers are from the repo or from the build plan, each with its source.

| Item | Status | Source |
|---|---|---|
| Spec, validator and the glasses runtime | Works in the Even Hub simulator | `npm run check`, and `npm run sim:check -w runtime` (renders and drives every valid spec). Both pass on 36e5fb9, 29 Nov: 66, 404 and 171 tests, and 41 specs. |
| Generation from a request | 20 everyday requests, run twice each, after the stricter validator of #114: 39 of 40 runs valid at the first answer. The one miss (Spanish phrases, run 1) sent back a malformed structure (`pages.menu` not an object), and its one repair round failed too, so 1 run failed; the same request passed in run 2. Neither error comes from #114's new rules. 3 requests refused honestly in both runs (bus times, snake, receipt photo); "remind me in 10 minutes" builds an app. 1 first answer had an on-screen lie, repaired clean, 0 left in a final app. 14 of 14 apps with a menu say how to open it. Median 6.5 s. Before #114 (214ad38): 39 of 40 first time, the miss passed after its repair. | `server/eval/TALLY.md` on `main` after #114 (fe0eb73), 27 Nov. Run through the Claude Code command line as a stand-in for the API, so the seconds include its start-up. |
| Changing an app by request | 8 of 8 change cases pass, including one honest refusal (count with the camera), with no repair round. Median 5.8 s. Earlier runs on 27 Nov gave 6, 8, 8, 7 and 8 of 8: the misses were model answers, not parsing ("count down from 20" kept the old count once). | `server/eval/EDITS.md` on `main` after #114 (fe0eb73), 27 Nov, same stand-in. |
| The whole app by voice | 6 spoken journeys in 4 accents: push-up counter (6.7 s from release to app), shopping list (6.7 s), rest timer (8.7 s), change to 45 seconds (10.3 s), a reminder refused with a 10 minute timer offered (13.4 s), "something for the gym" gave a gym checklist (12.4 s). Backing out during "Making your app..." stays home. On 29 Nov, on 36e5fb9 (after #150): rest timer 7.4 s, shopping list 7.9 s, change to 45 seconds 7.0 s, a table tennis score app 9.9 s, bus times refused in 13.8 s; the first request of the day, after two idle days, took 20.6 s (an earlier run on 9f756f6 gave 6.6 s, 8.4 s, 8.0 s and 10.7 s). | Mike's build plan, "Sixth results", 25 Nov 15:00, and the voice run of 29 Nov (section 3). Large speech model, computer voices, the same stand-in. |
| Spoken requests, from audio to app | 40 messy spoken requests (computer voices in several accents, ten of them with background noise): 39 of 40 right, the same as the two runs before. The only miss is speech to text: "Make me an app" was heard as "Make me a nap". Speech to text median 1.2 s, generation median 5.9 s (6.8 s on 26 Nov), worst 15.2 s, 3 of 40 over 12 s (5 on 26 Nov, 13 before that). Rerun with the speech prompt of #136: still 39 of 40, the same miss; generation median 6.4 s, 5 of 40 over 12 s. The prompt changed punctuation and wrote some numbers as digits, and heard "Coin flip" as "CoinFlip" (the app was still right), so the eval's word error rate rose from 0.053 to 0.081 on these clean computer voices. Its gain is in a quiet or noisy room (see #136). | `server/eval/SPOKEN.md`, runs `main-27nov` (214ad38) and `main-27nov-prompt` (after #136), 27 Nov. Local whisper large-v3-turbo, the same stand-in. |
| Example apps | Open with no model call | The six example requests are answered from the hand-written examples (#46). The build plan measured 0.06 s. |
| Real API speed | Not verified | No `ANTHROPIC_API_KEY` yet. Every time above went through the stand-in. |
| Telegram | Works live | 25 Nov, on a phone hotspot, with Mike's bot: pairing, a send and a 1 minute reminder all reached his phone, and the first-use pairing screen was completed live at 15:35 (comments on PR #50). The send (#25), the reminder (#49) and the Connect Telegram screen (#50) are merged. |
| Notion | Not verified live | Merged (#30), tested with a fake `fetch` only. Needs `NOTION_TOKEN` and `NOTION_PAGE_ID` (#57). |
| Server lock | Merged (#29, 26 Nov) | Tested live on a spare port before the merge (401, 429, the Host check, a device that cannot use another's Telegram pairing). |
| Real G2 glasses, Bluetooth timing, the iOS WebView | Not verified | Never run on a device. The hackathon accepts a simulator-only demo. |
| Deliberately not built | n/a | Generated code, an AI-driven page, images, real-time games, a hosted public backend. |

## 5. Checklist before Sun 29 Nov 2026, 19:59 UK

| When (UK) | Owner | Task |
|---|---|---|
| Done 25 Nov | Mike | Telegram bot created, and its token is in `server/.env`. |
| By Sat 28 Nov evening | Mike | Create a Notion integration, share one page with it, and set `NOTION_TOKEN` and `NOTION_PAGE_ID` in `server/.env` (never committed). Only needed if the Notion shot is kept. |
| By Sat 28 Nov | Mike and teammate | Contract PRs #29, #31, #49, #50, #75 and #114 are all merged. No contract PR is open. |
| By Sat 28 Nov | Mike | Two people who do not code try the app, 10 minutes each, with `docs/TESTING-WITH-PEOPLE.md`. Fix where both got stuck. |
| Done: Sun 29 Nov, 12:00 | Both | Feature freeze. No new features after noon (docs/PLAN.md). #150 (auto graphs) merged at about 14:05 UK after review, as the last feature. |
| Done 29 Nov | Claude | `npm run check` passes on 36e5fb9 (66 shared, 404 runtime, 171 server tests, 0 failed), `npm run build -w runtime` builds, and `npm run host:check -w runtime` passes 13 of 13 and `npm run sim:check -w runtime` passes with 41 specs. Re-run the checks if anything merges after 36e5fb9. |
| Done 29 Nov | Claude | Sections 3 and 4 of this file brought to the state of 36e5fb9, and the numbers in section 2 matched to `server/eval/TALLY.md`. |
| Sun by 16:00 | Mike | Record the video (3 minutes at most) on a network that reaches Telegram, using the shot list. Captions are fine. A captioned take already exists (2 minutes 47 seconds, section 3); Mike may still record his own. |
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
