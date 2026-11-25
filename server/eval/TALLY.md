# 20-request tally

Provider: claude-cli:claude-haiku-5-5. Run on 2026-11-25. 1 run per request, example requests not shortcut (the model is measured).

**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.

Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.
Lint 1st = runs whose first valid answer had on-screen lies (see src/lint.ts); Lint left = runs that still had them in the final answer.

| # | Request | Outcomes | Valid 1st | Lint 1st | Lint left | Median s |
|---|---|---|---|---|---|---|
| 1 | Count my push-ups, tap to add one. | spec | 1/1 | 0/1 | 0/1 | 9.6 |
| 2 | A shopping list where I add things by voice and tick them off. | spec | 1/1 | 0/1 | 0/1 | 7.7 |
| 3 | Tell my group chat I'm running 5 minutes late with one tap. | spec | 1/1 | 0/1 | 0/1 | 4.9 |
| 4 | A 30 second rest timer between sets. | spec | 1/1 | 0/1 | 0/1 | 7.8 |
| 5 | Walk me through making carbonara step by step. | spec | 1/1 | 0/1 | 0/1 | 8.8 |
| 6 | Remind me in 10 minutes to take the pasta off. | spec | 1/1 | 0/1 | 0/1 | 9.4 |
| 7 | Track how many glasses of water I drank today. | spec | 1/1 | 0/1 | 0/1 | 6.3 |
| 8 | Split a bill of 84 pounds between 4 people with a 12 percent tip. | spec | 1/1 | 0/1 | 0/1 | 8.6 |
| 9 | A packing list for a weekend trip that I can tick off. | spec | 0/1 | 0/1 | 0/1 | 13.6 |
| 10 | Show my next bus times. | cannot | 1/1 | 0/1 | 0/1 | 9.3 |
| 11 | Flip a coin when I tap. | spec | 1/1 | 0/1 | 0/1 | 5.1 |
| 12 | Keep score for a table tennis match, me against Sam. | spec | 1/1 | 0/1 | 0/1 | 10.0 |
| 13 | A breathing exercise: breathe in 4 seconds, hold 4, out 4. | spec | 1/1 | 0/1 | 0/1 | 11.1 |
| 14 | Let me dictate a quick thought and save it to Notion. | spec | 1/1 | 0/1 | 0/1 | 6.6 |
| 15 | Teach me 10 useful Spanish phrases for a restaurant. | spec | 1/1 | 0/1 | 0/1 | 10.0 |
| 16 | A pomodoro timer: 25 minutes work, 5 minutes break. | spec | 1/1 | 0/1 | 0/1 | 12.8 |
| 17 | Play snake. | cannot | 1/1 | 0/1 | 0/1 | 9.1 |
| 18 | A checklist before I leave the house: keys, wallet, phone, charger. | spec | 0/1 | 0/1 | 0/1 | 13.7 |
| 19 | Take a photo of this receipt and add it up. | cannot | 1/1 | 0/1 | 0/1 | 12.6 |
| 20 | A stretching routine: one stretch at a time, tap for the next. | spec | 1/1 | 0/1 | 0/1 | 10.1 |

## Totals

- Valid first time: 18 of 20 runs
- Valid only after repair: 2
- Failed (invalid after repair): 0
- Refused (cannot): 3
- Questions: 0
- Lint findings on the first valid answer: 0 of 20 runs
- Repaired clean after lint (first had findings, final has none): 0
- Findings left in the final answer: 0
- Median seconds: 9.4
- Apps whose menu pages say how to open the menu: 7 of 7

## Stability

Needs --runs 2 or more.

## Lint

No findings.

## Reasons for refusals and errors

- #10 run 1: Live bus times need a live feed the glasses cannot reach. Here is a notepad for times you read at the stop.
- #17 run 1: Snake needs continuous real-time movement, and the glasses cannot run real-time games.
- #19 run 1: No camera, and the glasses cannot read amounts from speech. Closest: tap in amounts and keep a running total.

## Missing tags, most frequent first

- background: 1
- camera: 1
- condition: 1
- image: 1
- live_data: 1
- realtime_game: 1
- voice_input: 1
