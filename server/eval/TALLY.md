# 20-request tally

Provider: claude-cli:claude-haiku-5-5. Run on 2026-11-27. 2 runs per request, example requests not shortcut (the model is measured).

**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.

Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.
Lint 1st = runs whose first valid answer had on-screen lies (see src/lint.ts); Lint left = runs that still had them in the final answer.

| # | Request | Outcomes | Valid 1st | Lint 1st | Lint left | Median s |
|---|---|---|---|---|---|---|
| 1 | Count my push-ups, tap to add one. | spec, spec | 2/2 | 0/2 | 0/2 | 4.9 |
| 2 | A shopping list where I add things by voice and tick them off. | spec, spec | 2/2 | 0/2 | 0/2 | 5.3 |
| 3 | Tell my group chat I'm running 5 minutes late with one tap. | spec, spec | 2/2 | 0/2 | 0/2 | 4.7 |
| 4 | A 30 second rest timer between sets. | spec, spec | 2/2 | 0/2 | 0/2 | 5.1 |
| 5 | Walk me through making carbonara step by step. | spec, spec | 2/2 | 0/2 | 0/2 | 8.8 |
| 6 | Remind me in 10 minutes to take the pasta off. | spec, spec | 2/2 | 0/2 | 0/2 | 5.5 |
| 7 | Track how many glasses of water I drank today. | spec, spec | 2/2 | 0/2 | 0/2 | 5.4 |
| 8 | Split a bill of 84 pounds between 4 people with a 12 percent tip. | spec, spec | 2/2 | 0/2 | 0/2 | 8.2 |
| 9 | A packing list for a weekend trip that I can tick off. | spec, spec | 2/2 | 0/2 | 0/2 | 5.7 |
| 10 | Show my next bus times. | cannot, cannot | 2/2 | 0/2 | 0/2 | 9.6 |
| 11 | Flip a coin when I tap. | spec, spec | 2/2 | 0/2 | 0/2 | 4.5 |
| 12 | Keep score for a table tennis match, me against Sam. | spec, spec | 2/2 | 0/2 | 0/2 | 7.6 |
| 13 | A breathing exercise: breathe in 4 seconds, hold 4, out 4. | spec, spec | 2/2 | 0/2 | 0/2 | 7.3 |
| 14 | Let me dictate a quick thought and save it to Notion. | spec, spec | 2/2 | 0/2 | 0/2 | 7.7 |
| 15 | Teach me 10 useful Spanish phrases for a restaurant. | spec, spec | 1/2 | 1/2 | 1/2 | 10.7 |
| 16 | A pomodoro timer: 25 minutes work, 5 minutes break. | spec, spec | 2/2 | 0/2 | 0/2 | 7.5 |
| 17 | Play snake. | cannot, cannot | 2/2 | 0/2 | 0/2 | 7.8 |
| 18 | A checklist before I leave the house: keys, wallet, phone, charger. | spec, spec | 2/2 | 0/2 | 0/2 | 5.4 |
| 19 | Take a photo of this receipt and add it up. | cannot, cannot | 2/2 | 0/2 | 0/2 | 7.6 |
| 20 | A stretching routine: one stretch at a time, tap for the next. | spec, spec | 2/2 | 0/2 | 0/2 | 9.2 |

## Totals

- Valid first time: 39 of 40 runs
- Valid only after repair: 1
- Failed (invalid after repair): 0
- Refused (cannot): 6
- Questions: 0
- Lint findings on the first valid answer: 1 of 40 runs
- Repaired clean after lint (first had findings, final has none): 1
- Findings left in the final answer: 1
- Median seconds: 6.4
- Apps whose menu pages say how to open the menu: 11 of 13

## Stability

Every request had the same outcome in every run.

## Lint

- 2x Page "main" mentions a menu, but the page has no menu. Either add a menu with the items the text promises, or remove the word "menu" from the text.

## First-answer errors

Why a first answer was sent back (lint findings are listed above). Each one cost a repair round.

- #15 run 2: pages.main.containers[1].items[9]: max 64 chars

## Reasons for refusals and errors

- #10 run 1: Live bus times need web data, which the glasses cannot fetch.
- #10 run 2: Live bus times need a live data feed, which the glasses cannot fetch.
- #17 run 1: Snake needs real-time movement, and the glasses cannot animate or run a game loop.
- #17 run 2: Snake needs real-time movement, which the glasses cannot run.
- #19 run 1: The glasses have no camera and cannot read a receipt, and spoken amounts cannot be added up.
- #19 run 2: Glasses have no camera to read a receipt, and voice input cannot turn spoken prices into numbers to add up.

## Missing tags, most frequent first

- math: 4
- camera: 2
- live_data: 2
- realtime_game: 2
- background: 1
- voice_input: 1
