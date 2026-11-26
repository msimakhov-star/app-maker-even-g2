# 20-request tally

Provider: claude-cli:claude-haiku-5-5. Run on 2026-11-26. 2 runs per request, example requests not shortcut (the model is measured).

**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.

Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.
Lint 1st = runs whose first valid answer had on-screen lies (see src/lint.ts); Lint left = runs that still had them in the final answer.

| # | Request | Outcomes | Valid 1st | Lint 1st | Lint left | Median s |
|---|---|---|---|---|---|---|
| 1 | Count my push-ups, tap to add one. | spec, spec | 2/2 | 0/2 | 0/2 | 4.8 |
| 2 | A shopping list where I add things by voice and tick them off. | spec, spec | 2/2 | 0/2 | 0/2 | 5.2 |
| 3 | Tell my group chat I'm running 5 minutes late with one tap. | spec, spec | 2/2 | 0/2 | 0/2 | 5.0 |
| 4 | A 30 second rest timer between sets. | spec, spec | 2/2 | 0/2 | 0/2 | 5.4 |
| 5 | Walk me through making carbonara step by step. | spec, spec | 2/2 | 0/2 | 0/2 | 7.9 |
| 6 | Remind me in 10 minutes to take the pasta off. | spec, spec | 2/2 | 0/2 | 0/2 | 5.7 |
| 7 | Track how many glasses of water I drank today. | spec, spec | 2/2 | 0/2 | 0/2 | 4.7 |
| 8 | Split a bill of 84 pounds between 4 people with a 12 percent tip. | spec, spec | 2/2 | 0/2 | 0/2 | 8.3 |
| 9 | A packing list for a weekend trip that I can tick off. | spec, spec | 1/2 | 0/2 | 0/2 | 9.2 |
| 10 | Show my next bus times. | cannot, cannot | 2/2 | 0/2 | 0/2 | 6.3 |
| 11 | Flip a coin when I tap. | spec, spec | 2/2 | 0/2 | 0/2 | 4.3 |
| 12 | Keep score for a table tennis match, me against Sam. | spec, spec | 1/2 | 0/2 | 0/2 | 9.7 |
| 13 | A breathing exercise: breathe in 4 seconds, hold 4, out 4. | spec, spec | 2/2 | 0/2 | 0/2 | 6.4 |
| 14 | Let me dictate a quick thought and save it to Notion. | spec, spec | 2/2 | 0/2 | 0/2 | 6.8 |
| 15 | Teach me 10 useful Spanish phrases for a restaurant. | error, spec | 1/2 | 0/2 | 0/2 | 10.3 |
| 16 | A pomodoro timer: 25 minutes work, 5 minutes break. | spec, spec | 2/2 | 0/2 | 0/2 | 9.0 |
| 17 | Play snake. | cannot, cannot | 2/2 | 0/2 | 0/2 | 7.4 |
| 18 | A checklist before I leave the house: keys, wallet, phone, charger. | spec, spec | 0/2 | 0/2 | 0/2 | 12.3 |
| 19 | Take a photo of this receipt and add it up. | cannot, cannot | 2/2 | 0/2 | 0/2 | 9.7 |
| 20 | A stretching routine: one stretch at a time, tap for the next. | spec, spec | 2/2 | 0/2 | 0/2 | 8.8 |

## Totals

- Valid first time: 35 of 40 runs
- Valid only after repair: 4
- Failed (invalid after repair): 1
- Refused (cannot): 6
- Questions: 0
- Lint findings on the first valid answer: 0 of 40 runs
- Repaired clean after lint (first had findings, final has none): 0
- Findings left in the final answer: 0
- Median seconds: 6.9
- Apps whose menu pages say how to open the menu: 12 of 13

## Stability

- #15 Teach me 10 useful Spanish phrases for a restaurant.: error, spec

## Lint

No findings.

## Reasons for refusals and errors

- #10 run 1: The glasses have no live data, so they cannot fetch real bus times.
- #10 run 2: Live bus times need web data, which the glasses cannot fetch.
- #15 run 1: answer: not valid JSON (unterminated JSON object in the answer)
- #17 run 1: Snake needs real-time movement, which the glasses cannot animate or run continuously.
- #17 run 2: Snake needs real-time movement, which the glasses cannot do.
- #19 run 1: Glasses have no camera, and they cannot add up prices. Closest: a receipt item checklist.
- #19 run 2: The glasses have no camera, cannot read a photo, and cannot add up amounts.

## Missing tags, most frequent first

- math: 3
- camera: 2
- image: 2
- realtime_game: 2
- background: 1
- live_data: 1
