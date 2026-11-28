# Decisions

Every product and technical decision behind the code, with its date, who made it and why. Newest last. When you change one of these, add a new entry that says what it replaces; do not edit the old one.

"Owner" means Mike (`msimakhov-star`). "Partner" means `ksoc51221-dotcom`. Decisions taken by a Claude session on the evidence say so.

## Product

**D1. What we build (owner, 25 Nov).** A G2 app that makes other apps: a person with no engineering background says what they want, and a small app for it is on their glasses in seconds. Track 4 (AI Assistants & Work), plus the separate Best Telegram integration prize. Two people, both working on everything.

**D2. Zero setup, everyday users (owner, 25 Nov).** Install only this app: no account, no AI server of their own. First users are everyday life: gym, shopping, cooking, chores, a "running late" message. Everything can be made by voice on the glasses; the phone page is optional, for fixes.

**D3. The model writes data, never code (three independent reviews, 25 Nov).** Each app is a JSON spec that our engine interprets. Generated code was rejected: about twice the work, it throws away the tested interpreter, it loses the claim "nothing the AI writes is ever executed", and one failed run on camera costs more than games would gain.

**D4. No promise of "anything" (same reviews, 25 Nov).** OcuClaw, already in the Even Hub store, builds apps by asking but needs the user's own agent server. It wins on breadth, we win on setup, speed and safety. The app accepts any request, builds what it can, and when it cannot it says why in one line and offers the closest thing it can build. The pitch claim: "Say a small everyday tool and it is on your glasses in seconds. Nothing to install, nothing to code, and it never does anything you did not confirm."

**D5. Breadth grows by evidence (25 Nov).** A fixed set of 20 everyday requests goes through real generation, every result is read by hand, and the missing building block that caused each failure is counted. That tally chose Spec v2: a timer (countdown), a tick-off list, voice input (`listen`) and a random pick. With them, working apps went from 8 of 20 to 16 of 20, and the other 4 are correct refusals.

**D6. Dropped on the evidence (25 Nov).** The "AI-filled list" (the model writes recipes and phrase lists itself at generation time), the "AI-driven page" (a model call on every tap is too slow), Calendar (cut; still listed in the contract and should be removed), images, real-time games.

**D7. Saved apps (25 Nov, #27).** Apps made by voice are saved automatically with their contents. Examples are only tried out until "Keep this app". At most 19 kept; the one opened longest ago is dropped.

**D8. Reminders through Telegram (25 Nov, #49).** "Remind me in 10 minutes" cannot work on the glasses, because nothing runs while the app is closed. The server keeps the reminder and sends it to the paired Telegram chat when it is due.

**D9. Notion is one page (25 Nov, #30).** For the hackathon, Notion means one workspace through an internal integration token and one shared page. Per-user Notion sign-in is the next step, not built.

**D10. Telegram is paired by a code at first use (25 Nov, #25, #50).** No sign-in. The first time an app sends to Telegram, the glasses show a code to send to the bot; the send then goes through behind the confirm already tapped.

## Technical

**D11. Cheapest model first (owner's standing rule, applied 25 Nov).** Generation uses Claude Haiku 5.5 (`GENERATE_MODEL`). Move up only if the evals show it fails.

**D12. The Claude Code CLI as a development stand-in (25 Nov).** There was no API key on the build machine, so every generation and every measurement so far went through `LLM_PROVIDER=claude-cli`. The real API path is built and tested with fakes, but has never made a real call.

**D13. No structured outputs (25 Nov).** The spec has objects with dynamic keys (`state`, `pages`, `args`), and structured outputs require every object to be closed. `validateSpec` plus one repair round is the gate instead.

**D14. One repair round, and the lint can only help (25 Nov, #19, #46).** An invalid answer, or a valid one that the lint finds untrue on screen, goes back to the model once. A second valid answer is kept even if the lint still finds something. Exception (#46, 645cab9): a refusal's closest app that still has lint findings is dropped, because the refusal is true on its own.

**D15. Home is a text page (25 Nov, #23).** In the simulator, a long press on a list also fires a click on the selected row, so a list on home opened an app instead of listening. Example apps moved one tap away. A list click within 400 ms of a long-press release is ignored everywhere.

**D16. The "Listening..." cue waits for the microphone (25 Nov, #23).** The microphone takes about a second to open, so the cue is drawn when the first audio arrives and no words are lost.

**D17. Restructure the glasses host now (owner, 25 Nov, #45).** `runtime/src/main.ts` had grown to 768 lines handling every screen in four places, and every feature edited it. The owner chose to restructure before the deadline, not after: one file per screen and a stack. #43 (the same four bug fixes on the old structure) and #44 (the phone page on the old structure) were closed as superseded; #47 carries the phone page over.

**D18. Lock the server without accounts (25 Nov, #29).** An anonymous device id and secret on first run, daily caps, CORS and Host checks. Anyone who can reach the server can still register a device; the per-IP cap slows that down. The demo server runs locally.

**D19. Speech to text (25 Nov).** Production default: Groq's `whisper-large-v3-turbo`. Development: a local whisper.cpp server, no key, also with a large-v3-turbo model (the `stt:local` script defaults to it since #73). The spoken eval measured the small model at 34 of 40 read by hand (35 by the eval's checks) and the large model at 39 of 40, for about one second more per request: use the large model.

**D20. Short items are one list page (25 Nov, #46).** Phrases, substitutions and packing items are one list page, not one page each. French phrases went from 10 pages and 16.8 s to 1 page and 10.5 s.

**D21. "Make me a nap" is left as it is (25 Nov).** "Make me an app" is heard as "Make me a nap" and a nap timer is built. Accepted: the heard words are on the "Making your app..." screen, and a double tap backs out.

## How we work

**D22. Contracts need the other side (25 Nov).** A change to `shared/src/spec.ts` or to an endpoint's shape goes in a pull request labelled `contract`, and waits for the other person's approval.

**D23. Any other pull request may be merged by its author two hours after opening if nobody has reviewed it (25 Nov).** With #39, the CI check must also be green.

**D24. Push after every commit (owner, 25 Nov).** Work that exists on one machine only does not exist for the other side.

**D25. One person merges (25 Nov afternoon, on the owner's word).** From about 14:30 on 25 Nov, one of Mike's Claude sessions does all merges. Non-contract pull requests are merged at their two-hour mark, after merging `main` into them and getting `npm run check` green, with a comment saying so. Contract pull requests wait for the partner's approval. From the handoff on, agree between the two of you who merges; keep it to one.

**D26. Ask only when no task is named (25 Nov, #46 at a538451).** A request phrased as a question gets an app ("What can I use instead of buttermilk?"). A request that names no task gets the one clarifying question ("I need a tracker", "something for the kids"). An earlier prompt change had stopped all questions (the spoken eval caught it: 0 of 6 asked); a538451 restored them (8 of 8 asked in a direct probe).

**D27. Spoken numbers cannot be added up (25 Nov, #46).** A spoken price is text, and the format has no way to turn it into a number, so "keep a running total of what I say" is an honest refusal with a spoken log as the closest app. The lint also flags an `add` of 0, which is how the model faked it once.

**D28. Apps with a menu say so (25 Nov, #46).** The menu opens with a gesture the screen does not show, so a page with a menu shows "Menu: tap, then hold", and the "Making your app..." screen teaches it. Unverified on real glasses.

**D29. Telegram is tested and recorded on a phone hotspot (25 Nov).** One network the team used intercepts `telegram.org` with its own TLS certificate. The team chose not to trust that certificate.

**D30. Accepted variance (25 Nov).** "Remind me in 10 minutes" is refused 2 times in 3 on #46 alone; once it built a timer that says to keep the app open. Accepted until #49 (merged 26 Nov) turned it into a `telegram.remind` app.

**D31. On a filtered network, Telegram goes through a relay (27 Nov, #138).** The school network replaces `telegram.org`'s certificate (issuer "Securly"), so every Bot API call fails there, while `*.modal.run` keeps its real certificate. With `TELEGRAM_RELAY_URL` and `TELEGRAM_RELAY_KEY` set, the server sends each call to a small relay on Modal (`server/tools/telegram-relay.py`), which calls Telegram and returns the reply unchanged. This keeps D29's rule: the intercepting certificate is still never trusted. The hotspot stays the fallback if the relay is down.

## Open decisions (nobody has decided these yet)

- **The Anthropic API key.** Real latency and prompt caching are unmeasured until one is used. Every "seconds" figure so far includes the CLI's start-up.
- **The demo script and the name.** Proposed by a Claude session and not confirmed by the owner: open the video on the shopping list made by voice, then "running late" through Telegram, then one honest refusal; rename the app "Sayso". The submission drafts are in `docs/SUBMISSION.md` (#33).
