# 20-request tally

Provider: claude-cli:claude-haiku-5-5. Run on 2026-11-25.

**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up, so they are slower than the API will be.

Outcome: spec = an app was built; cannot = honest refusal; question = asked once; error = still invalid after one repair.

| # | Request | Outcome | Valid 1st | Valid after repair | Seconds | Missing | Reason / errors |
|---|---|---|---|---|---|---|---|
| 1 | Count my push-ups, tap to add one. | spec | yes | no | 4.4 | - |  |
| 2 | A shopping list where I add things by voice and tick them off. | cannot | yes | no | 12.0 | voice_input, list_state, other:text-entry | Adding items by voice or typing is not possible: the spec has no voice or text input, and lists cannot grow at runtime. |
| 3 | Tell my group chat I'm running 5 minutes late with one tap. | spec | yes | no | 5.6 | - |  |
| 4 | A 30 second rest timer between sets. | cannot | yes | no | 8.3 | - | Cannot count down 30 seconds: the glasses run no timers and no background alerts. |
| 5 | Walk me through making carbonara step by step. | spec | yes | no | 13.8 | - |  |
| 6 | Remind me in 10 minutes to take the pasta off. | cannot | yes | no | 9.7 | timer, background | The glasses cannot count down or send a reminder while the app is closed, so a 10-minute alert is not possible. |
| 7 | Track how many glasses of water I drank today. | spec | yes | no | 7.3 | other:daily reset |  |
| 8 | Split a bill of 84 pounds between 4 people with a 12 percent tip. | spec | yes | no | 9.4 | math |  |
| 9 | A packing list for a weekend trip that I can tick off. | spec | no | yes | 11.2 | list_state |  |
| 10 | Show my next bus times. | cannot | yes | no | 5.9 | live_data | Glasses cannot fetch live bus times; the spec has no live data action. |
| 11 | Flip a coin when I tap. | cannot | yes | no | 10.4 | random | The glasses cannot pick random results, so they cannot flip a coin. Closest: you flip a real coin and log the result. |
| 12 | Keep score for a table tennis match, me against Sam. | spec | yes | no | 9.1 | condition |  |
| 13 | A breathing exercise: breathe in 4 seconds, hold 4, out 4. | spec | yes | no | 11.3 | timer |  |
| 14 | Let me dictate a quick thought and save it to Notion. | cannot | yes | no | 7.5 | voice_input | Dictation is not possible: the spec has no voice input, and long press (voice) is reserved by the runtime. |
| 15 | Teach me 10 useful Spanish phrases for a restaurant. | spec | no | yes | 15.1 | - |  |
| 16 | A pomodoro timer: 25 minutes work, 5 minutes break. | cannot | yes | no | 11.1 | timer, background | Glasses cannot count down 25 or 5 minutes or alert you when a phase ends. |
| 17 | Play snake. | cannot | no | yes | 12.6 | realtime_game, timer, random, condition | Snake needs live movement and a running clock, which the glasses cannot run. |
| 18 | A checklist before I leave the house: keys, wallet, phone, charger. | spec | yes | no | 4.7 | - |  |
| 19 | Take a photo of this receipt and add it up. | cannot | no | yes | 14.2 | camera, image, number entry | No camera to photograph the receipt, and no way to enter amounts to add up. |
| 20 | A stretching routine: one stretch at a time, tap for the next. | spec | yes | no | 11.8 | timer |  |

## Totals

- Valid first time: 16 of 20
- Valid after repair: 4
- Failed (invalid after repair): 0
- Refused (cannot): 9
- Questions: 0
- Median seconds: 10.1

## Missing tags, most frequent first

- timer: 5
- background: 2
- condition: 2
- list_state: 2
- random: 2
- voice_input: 2
- camera: 1
- image: 1
- live_data: 1
- math: 1
- number entry: 1
- other:daily reset: 1
- other:text-entry: 1
- realtime_game: 1
