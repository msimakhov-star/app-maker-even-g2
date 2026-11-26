# 20-request tally

Provider: claude-cli:claude-haiku-5-5. Run on 2026-11-26. 2 runs per request, example requests not shortcut (the model is measured).

**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.

Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.
Lint 1st = runs whose first valid answer had on-screen lies (see src/lint.ts); Lint left = runs that still had them in the final answer.

| # | Request | Outcomes | Valid 1st | Lint 1st | Lint left | Median s |
|---|---|---|---|---|---|---|
| 1 | Count my push-ups, tap to add one. | spec, spec | 2/2 | 0/2 | 0/2 | 4.3 |
| 2 | A shopping list where I add things by voice and tick them off. | spec, spec | 2/2 | 0/2 | 0/2 | 5.9 |
| 3 | Tell my group chat I'm running 5 minutes late with one tap. | spec, spec | 2/2 | 0/2 | 0/2 | 4.8 |
| 4 | A 30 second rest timer between sets. | spec, spec | 2/2 | 0/2 | 0/2 | 5.5 |
| 5 | Walk me through making carbonara step by step. | spec, spec | 2/2 | 0/2 | 0/2 | 7.2 |
| 6 | Remind me in 10 minutes to take the pasta off. | cannot, cannot | 1/2 | 0/2 | 0/2 | 13.1 |
| 7 | Track how many glasses of water I drank today. | spec, spec | 2/2 | 0/2 | 0/2 | 5.7 |
| 8 | Split a bill of 84 pounds between 4 people with a 12 percent tip. | spec, spec | 2/2 | 0/2 | 0/2 | 9.2 |
| 9 | A packing list for a weekend trip that I can tick off. | spec, spec | 1/2 | 0/2 | 0/2 | 8.3 |
| 10 | Show my next bus times. | cannot, cannot | 2/2 | 0/2 | 0/2 | 8.6 |
| 11 | Flip a coin when I tap. | spec, spec | 2/2 | 0/2 | 0/2 | 5.5 |
| 12 | Keep score for a table tennis match, me against Sam. | spec, spec | 2/2 | 0/2 | 0/2 | 7.4 |
| 13 | A breathing exercise: breathe in 4 seconds, hold 4, out 4. | spec, spec | 2/2 | 0/2 | 0/2 | 7.5 |
| 14 | Let me dictate a quick thought and save it to Notion. | spec, spec | 2/2 | 0/2 | 0/2 | 8.5 |
| 15 | Teach me 10 useful Spanish phrases for a restaurant. | spec, spec | 2/2 | 0/2 | 0/2 | 8.1 |
| 16 | A pomodoro timer: 25 minutes work, 5 minutes break. | spec, spec | 2/2 | 0/2 | 0/2 | 8.2 |
| 17 | Play snake. | cannot, cannot | 2/2 | 0/2 | 0/2 | 7.1 |
| 18 | A checklist before I leave the house: keys, wallet, phone, charger. | spec, spec | 2/2 | 0/2 | 0/2 | 6.3 |
| 19 | Take a photo of this receipt and add it up. | cannot, cannot | 2/2 | 0/2 | 0/2 | 8.4 |
| 20 | A stretching routine: one stretch at a time, tap for the next. | spec, spec | 2/2 | 1/2 | 0/2 | 13.4 |

## Totals

- Valid first time: 38 of 40 runs
- Valid only after repair: 2
- Failed (invalid after repair): 0
- Refused (cannot): 8
- Questions: 0
- Lint findings on the first valid answer: 1 of 40 runs
- Repaired clean after lint (first had findings, final has none): 1
- Findings left in the final answer: 0
- Median seconds: 7.4
- Apps whose menu pages say how to open the menu: 13 of 13

## Stability

Every request had the same outcome in every run.

## Lint

- 1x Page "s1" has a label "Swipe down:" but nothing happens on a swipe down. Either add an on.swipe_down action, or remove that label.

## Reasons for refusals and errors

- #6 run 1: Glasses apps run only while open, so a reminder cannot ring while the app is closed.
- #6 run 2: Reminders cannot go off while the app is closed. This timer counts down only while it is open on screen.
- #10 run 1: Live bus times need data the glasses cannot fetch. Here is a list you can fill by voice from the stop sign.
- #10 run 2: Live bus times need web data the glasses cannot fetch. Here is a manual timetable you fill by voice.
- #17 run 1: Snake needs real-time movement, which the glasses cannot run. Here is a dice roll you can play instead.
- #17 run 2: Snake needs real-time movement, which the glasses cannot run. Here is a dice roll instead.
- #19 run 1: The glasses have no camera, and voice input cannot turn spoken prices into numbers to add up.
- #19 run 2: Cannot photograph receipts or add up prices. Voice input can't turn spoken amounts into numbers.

## Missing tags, most frequent first

- math: 4
- background: 3
- camera: 2
- live_data: 2
- realtime_game: 2
- image: 1
