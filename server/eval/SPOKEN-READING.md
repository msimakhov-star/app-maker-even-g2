# Spoken eval: what the 40 results say when read by hand

**Four runs so far.** The first sections below are the reading of the baseline run (`small`). "Second run: the large speech model" reads the `large` run. "Third run: the large model with the fixes" reads `large-v2`, made after the prompt and lint changes of 25 Nov (35-generate-quality at 645cab9). "Fourth run: asking restored" reads `large-v3`, on 35-generate-quality at a538451. **The fourth run is the current state.**

`SPOKEN.md` is written by the runner (`npm run eval:spoken -w server`) and scores each request with one narrow automatic check. This file is the reading of every result by hand, from `results/spoken.json`, for the run of 25 Nov 2026 (Claude Haiku 5.5 through the Claude Code CLI, whisper.cpp `ggml-small` for speech to text). It is not regenerated: update it by hand after a new run.

## The corrected score: 34 of 40, not 35

The runner reports 35 of 40. One of its passes is wrong:

- **#25** "Useful French phrases for ordering food, about ten." was heard as "useful **friend** phrases". The app that came back has ten English lines for eating out with a friend ("What are you in the mood for?"). It is valid, it has ten pages, and the request had no check, so it counted as a pass. It is the wrong app.

So 34 requests gave the right result and 6 did not.

## Failures by cause, ranked

| # | Cause | Count | Requests |
|---|---|---|---|
| 1 | Speech to text misheard a word that changed the meaning | 4 | #16, #25, #36, #38 |
| 2 | The model guessed where it should have asked | 1 (plus 2 allowed guesses) | #18 (and #4, #34) |
| 3 | A pretend app: valid, no lint finding, and it does nothing | 1 | #9 |
| 4 | Slow: over 12 seconds from end of speech to app | 9 of 40 | #10, #12, #13, #22, #23, #24, #25, #34, #38 |
| 5 | The eval's own checks are too narrow to see a wrong app | 1 seen, 6 requests exposed | #25 (no check on the app for #4, #13, #14, #25, #34, #37, or on the closest apps of refusals) |

### 1. Mishearing (4)

- **#36** "Dice." was heard as "guys." The model asked what kind of app was wanted, which is a fair recovery, but the wearer did not get dice.
- **#38** "Make me an app." was heard as "Make me an **ab**." The model built "Abs", a seven-page workout, in 18 seconds. The runner filed this under wrong kind, because the word error rate was 0.25, right at its threshold.
- **#16** "Pick which kid goes first, **Maya or** Josh." was heard as "**my old** Josh". The model asked how many kids there were besides Josh.
- **#25** "French" was heard as "friend" (above).

What they share: three are short or one-word requests, and two hinge on a name or a single content word. Longer requests survived the same kind of slip: "Hacking list for a weekend in Edinburgh" still became a packing list, "Chorchart" still became a chore chart, and "pajamas" for "pyjamas" changed nothing. Numbers said as words were always heard right ("six and a half minutes" gave 390 seconds, "a hundred and twenty quid" with "ten percent on top" gave 26.40 each).

Speech to text itself is fast: median 0.4 s, worst 0.6 s. The cost is accuracy on short phrases, not time.

Options, cheapest first: show the heard words long enough to cancel (the busy screen already shows them); ask "Did you say ...?" when the transcript is one or two words; give whisper a vocabulary hint (app, dice, timer, French, the names of the examples); try a larger whisper model and rerun this eval to see what it buys.

### 2. Guessing instead of asking (1 failure, 2 allowed guesses)

- **#18** "Um, something for the kids." gave "Fun with kids", a random activity picker. Nothing in the request pointed at that.
- **#4** "Something for the gym." gave a rest timer, and **#34** "Timer." gave a timer with a default length. Both were allowed by the expectation, and both are guesses.

The model asked only when the request named no subject at all: "I need a tracker", "can you help me with my day". With a subject and no task ("for the kids", "for the gym") it picks one. Of the six requests written to draw a question, two drew one (#39, #40), two were guessed and allowed (#4, #34), one was guessed and should not have been (#18), and one was misheard (#38).

### 3. A pretend app (1)

- **#9** "Keep a running total of what I've spent, I'll say the prices as I go." gave "Spending total". A tap records the spoken price into `last`, then runs `{ "do": "add", "key": "total", "by": 0 }`. The total never moves. The screen says "SPENT SO FAR" and "Tap: add a price". The spec is valid and lint found nothing.

This is the failure the product can least afford: the honest answer is a refusal, because a spoken price is text and the spec has no way to turn text into a number. The lint has no rule for an `add` whose `by` is 0, or for a `listen` whose words are shown but never used for the thing the screen promises.

The other five impossible requests were refused honestly, each with a sensible closest app: Tesco opening hours, bins every Thursday (closest: a checklist), the next train (closest: say the time off the board), a photo of a menu (closest: restaurant phrases), music.

### 4. Slow (9 of 40)

Generation took a median of 8.5 s and at worst 18.2 s, through the CLI, which adds its own start-up. The slow ones are the apps with written content on many pages (a recipe on 7 pages, 10 phrases on 10 pages) and the ones that needed a second round. These numbers are not the real API's: that is still unmeasured.

### 5. The eval's checks are narrow

The automatic checks look for one structural fact (a countdown exists, a tick list exists). They cannot see whether the content is right, which is how #25 passed. Six requests that can end in an app have no check on that app, and the closest apps of refusals are not checked either. A language or content check on the content requests, or a second model as a judge, would close this.

## What worked, checked by hand

- **Timers:** every length was right. 90 s, 6:30, 10 minutes followed by 2 minutes on its own page, and a 3 hour countdown that says "Counts only while this app is open".
- **Lists:** "milk, eggs, bread and bananas already on it" came preloaded with those four. The chore chart, cleaning checklist and packing list all tick, and have a reset where one was asked for.
- **Messages:** all three Telegram sends ask for a confirm tap. "Show me my latest Telegram message" reads and shows it, with no model step.
- **Sums:** 120 with 10 percent between 5 gave 26.40. 200 g of flour gave "about 1.6 cups" with its assumption stated.
- **Hesitations and rambling:** "um", "uh", "like", "so basically" and a 40-word ramble made no difference.
- **Background noise:** 10 requests had pink noise mixed in. 2 of the 4 mishearings were among them (#16, #36), so noise may matter for short phrases, but 10 is too few to say.

## Second run: the large speech model (`large`)

Same 40 requests, same voices, same prompt and code. Only the speech step changed: whisper.cpp `ggml-large-v3-turbo` in place of `ggml-small`. Read by hand from `results/spoken-large.json`.

### The score: 39 of 40, by the runner and by hand

I read all 40 again. No pass hides a wrong app this time: "French phrases" came back as ten French phrases with their English, and every timer length, list and message was right.

| | small | large |
|---|---|---|
| Right result, by hand | 34 | 39 |
| Transcripts that differ from the words spoken | 19 | 9 |
| Mean word error rate | 0.103 | 0.048 |
| Speech to text, median / worst | 0.4 s / 0.6 s | 1.5 s / 2.2 s |
| Generation, median / worst | 8.5 s / 18.2 s | 8.8 s / 22.3 s |
| Over 12 seconds in total | 9 | 13 |

### What the larger model fixed, and what it did not

- **Fixed by the speech step (3 of the 4 mishearings):** #16 "Maya or Josh" is heard right and gives a picker. #25 "French" is heard right and gives French. #36 "Dice." is heard right and gives two dice.
- **Still misheard (1):** #38 "Make me an app." is now heard as "Make me a **nap**." (it was "an ab"). The model built a 20 minute nap timer. A three-word request with no subject is still fragile, and the model still builds what it hears where it should ask.
- **Changed, but NOT because of the speech step (2):**
  - #9 (the running total of spoken prices) is now an honest refusal with a sensible closest app, a list of the prices said. Its transcript is word for word the same in both runs. The model simply answered differently this time. The pretend app from the first run can come back: nothing was fixed.
  - #18 "Um, something for the kids." now draws a question. The transcript differs by one word ("Um" against "Come"), which is unlikely to be the reason.

So the speech model accounts for 3 of the 5 requests that moved from wrong to right. The other 2 are the language model's own variation between runs, and they are the reason one run is not enough to call cause 2 (guessing) or cause 3 (a pretend app) fixed.

### The cost: about one second

Speech to text went from a median of 0.4 s to 1.5 s. That pushed four more requests over 12 seconds in total (13 against 9). Generation is still where the time goes.

### New in this run: untrue labels on the closest app of a refusal (2)

- #8 (Tesco opening hours): the closest app says "Tap: edit in the menu", and a tap does nothing.
- #32 (photo of a menu): the closest app mentions a menu that it does not have.

The runner lints the closest app, and `generateApp` does not: its repair round only looks at the main spec. A refusal's closest app is exactly what the wearer is invited to tap into, so it deserves the same lint, or should be dropped when it has findings.

### A small wart, not counted as a failure

- #20 (cleaning checklist "... and a reset for next week"): the list has a working "untick all", and also an item called "Reset for next week". The request's last clause was read both as a feature and as an item.

## Third run: the large model with the fixes (`large-v2`)

Same 40 requests and the same large speech model. What changed is the generation side: a lint rule for an `add` of 0, a prompt line that spoken words cannot be added up, short items on one list page instead of one page each, a request phrased as a question framed as a request for an app, and a refusal's closest app dropped when it still has lint findings after the repair. Read by hand from `results/spoken-large-v2.json`.

### The score: 36 of 40, by the runner and by hand

| | small | large | large with the fixes |
|---|---|---|---|
| Right result | 34 by hand (runner: 35) | 39 | 36 |
| Expected an app | 25 of 28 by hand | 28 of 28 | 28 of 28 |
| Expected a refusal | 5 of 6 | 6 of 6 | 6 of 6 |
| Requests written to draw a question that drew one | 2 of 6 | 3 of 6 | **0 of 6** |
| Needed a second round | 2 | 4 | 1 |
| Untrue labels left (lint) | 0 | 2 | 0 |
| Generation, median / worst | 8.5 s / 18.2 s | 8.8 s / 22.3 s | 9.0 s / 18.4 s |
| Over 12 seconds in total | 9 | 13 | 12 |

### What the fixes did

- **The pretend app is gone.** #9 (a running total of spoken prices) is refused first time, with the reason "voice input stores words as text, not numbers" and a list of the prices said as the closest app. In the large run the same refusal was luck. Here it comes with a lint rule and a test on the exact app from the first run.
- **No untrue labels are left.** The two closest apps that lied in the large run are honest now: for Tesco opening hours the closest is a plain note saying where to look.
- **Fewer second rounds.** One request needed a repair (4 in the large run). "What can I use instead of buttermilk?" came back as an app first time.
- **Short items are one page.** The French phrases are one list page, and took 10.5 s against 16.8 s.

### What they did not do: it is not faster overall

The median generation time is 9.0 s against 8.8 s, and 12 requests are over 12 seconds against 13. The saving on the list apps is real but small next to the model's own time per call. The numbers still include the command-line tool's start-up, and the real API is still unmeasured.

### A regression: the model stopped asking

None of the six requests written to draw a question drew one.

- **#39** "I need a tracker." asked "What should the tracker track?" in both earlier runs. Now it builds a tap counter called "Tracker".
- **#40** "Uh, can you help me with my day?" asked in both earlier runs. Now it builds an empty checklist called "My day".
- **#18** "Um, something for the kids." builds "Dice for kids".

Two requests that asked in two runs out of two both flipped in the same run, right after a prompt change that tells the model to treat a question as a request for an app. That is unlikely to be chance, but one run cannot prove it. The cheap way to settle it: run #18, #39 and #40 five times each on the prompt before and after that change.

The apps it builds for these are not wrong, and a guess that opens in seconds may be better for the wearer than a question. That is a product choice. What matters is that it changed without anyone choosing it.

### Still failing for the same reason

- **#38** "Make me an app." is heard as "Make me a nap." and builds a nap timer. Left as it is on purpose: the heard words are on the "Making your app..." screen, and a double tap backs out.

### The same small wart

- **#20** again has "Reset for next week" both as a working menu item and as an item in the list.

## Fourth run: asking restored (`large-v3`)

Same 40 requests and the same large speech model, on 35-generate-quality at a538451. The one change since the third run: a request that names no task gets the one clarifying question again, while a request phrased as a question still gets an app. Read by hand from `results/spoken-large-v3.json`.

### The score: 39 of 40, by the runner and by hand

| | small | large | large with the fixes | **large, asking restored** |
|---|---|---|---|---|
| Right result | 34 by hand (runner: 35) | 39 | 36 | **39** |
| Expected an app | 25 of 28 by hand | 28 of 28 | 28 of 28 | 28 of 28 |
| Expected a refusal | 5 of 6 | 6 of 6 | 6 of 6 | 6 of 6 |
| Expected a question (or allowed one) | 4 of 6 | 5 of 6 | 2 of 6 | 5 of 6 |
| Pretend apps (an `add` of 0 or similar) | 1 | 0 (by luck) | 0 | 0 |
| Untrue labels left | 0 | 2 | 0 | 0 |
| Needed a second round | 2 | 4 | 1 | 3 |
| Generation, median / worst | 8.5 s / 18.2 s | 8.8 s / 22.3 s | 9.0 s / 18.4 s | 8.8 s / 25.0 s |
| Over 12 seconds in total | 9 | 13 | 12 | 13 |

I read all 40 apps, questions and refusals. No pass hides a wrong app.

### What changed since the third run

- **Asking is back, and only where it should be.** Every request that names no task asked its one question with three sensible options: "Something for the gym" (count reps, rest timer, workout checklist), "Um, something for the kids", "Timer.", "Notes.", "I need a tracker.", "Uh, can you help me with my day?". The only expected question that did not come is #38, which is a mishearing (below).
- **Everything the third run fixed stayed fixed.** #9 (a running total of spoken prices) is refused honestly, this time with a plain tap-to-add total (+1 on tap, +5, +10, +20 in the menu) as the closest app. No `add` of 0 anywhere, no untrue labels left, the French phrases are one list page, and "What can I use instead of buttermilk?" is still built as an app first time.
- **Every app with a menu says "Menu: tap, then hold".**

### Still failing for the same reason

- **#38** "Make me an app." is heard as "Make me a nap." and builds a 20 minute nap timer (accepted, see `docs/DECISIONS.md` D21).

### Worth knowing

- **"Notes." took 25 seconds to come back with a question.** It is the slowest result in the four runs, and a question should be the cheapest answer there is. Through the CLI stand-in, so the real API may differ, but it is worth a look once there is a key.
- **Slow requests did not get fewer:** 13 over 12 seconds. The time is the model's, not the speech step's (1.2 s median).
- **One small content flaw, not counted:** the three-exercise workout (#3) shares one "Sets" count across all three exercises instead of one each.
- **Variance:** one run per configuration. The direct probe on a538451 (by the session that made the change) gave 8 of 8 questions on the vague requests and "remind me in 10 minutes" refused 2 times in 3.

