# 20-request tally

Provider: claude-cli:claude-haiku-5-5. Run on 2026-11-25.

**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.

Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.

| # | Request | Outcome | Valid 1st | Valid after repair | Seconds | Missing | Reason / errors |
|---|---|---|---|---|---|---|---|
| 1 | Count my push-ups, tap to add one. | spec | yes | no | 4.7 | - |  |
| 2 | A shopping list where I add things by voice and tick them off. | spec | yes | no | 5.2 | - |  |
| 3 | Tell my group chat I'm running 5 minutes late with one tap. | spec | yes | no | 5.7 | - |  |
| 4 | A 30 second rest timer between sets. | spec | yes | no | 6.4 | - |  |
| 5 | Walk me through making carbonara step by step. | spec | yes | no | 9.0 | - |  |
| 6 | Remind me in 10 minutes to take the pasta off. | cannot | yes | no | 10.2 | background | Glasses can't remind you while the app is closed. A 10-minute timer works only while it is open on screen. |
| 7 | Track how many glasses of water I drank today. | spec | yes | no | 6.8 | - |  |
| 8 | Split a bill of 84 pounds between 4 people with a 12 percent tip. | spec | yes | no | 7.6 | - |  |
| 9 | A packing list for a weekend trip that I can tick off. | spec | no | yes | 11.9 | - |  |
| 10 | Show my next bus times. | cannot | yes | no | 9.9 | live_data | Live bus times need a live data feed, which the glasses cannot fetch. |
| 11 | Flip a coin when I tap. | spec | yes | no | 5.5 | - |  |
| 12 | Keep score for a table tennis match, me against Sam. | spec | yes | no | 8.6 | - |  |
| 13 | A breathing exercise: breathe in 4 seconds, hold 4, out 4. | spec | yes | no | 12.2 | - |  |
| 14 | Let me dictate a quick thought and save it to Notion. | spec | yes | no | 8.2 | - |  |
| 15 | Teach me 10 useful Spanish phrases for a restaurant. | spec | no | yes | 18.4 | - |  |
| 16 | A pomodoro timer: 25 minutes work, 5 minutes break. | spec | yes | no | 15.4 | - |  |
| 17 | Play snake. | cannot | yes | no | 7.2 | realtime_game | Snake needs continuous real-time movement, which the glasses cannot run. |
| 18 | A checklist before I leave the house: keys, wallet, phone, charger. | spec | no | yes | 11.2 | - |  |
| 19 | Take a photo of this receipt and add it up. | cannot | yes | no | 13.7 | - | The glasses have no camera, so they cannot read a receipt photo. Say each line and price instead. |
| 20 | A stretching routine: one stretch at a time, tap for the next. | spec | yes | no | 10.9 | - |  |

## Totals

- Valid first time: 17 of 20
- Valid after repair: 3
- Failed (invalid after repair): 0
- Refused (cannot): 4
- Questions: 0
- Median seconds: 8.8

## Missing tags, most frequent first

- background: 1
- live_data: 1
- realtime_game: 1
