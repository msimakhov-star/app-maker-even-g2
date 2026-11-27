# Edits eval

Provider: claude-cli:claude-haiku-5-5. Run on 2026-11-27. Each case edits a hand-written example spec with one spoken change; a check function judges the result, and a returned app must also be lint clean.

**Measured through the Claude Code CLI as a stand-in, not the API.** The seconds include CLI start-up.

| # | Example | Change | Outcome | Result | Attempts | Seconds |
|---|---|---|---|---|---|---|
| 1 | shopping-list | Change the title to groceries | spec | pass | 1 | 4.9 |
| 2 | rest-timer | Make the rest 45 seconds | spec | pass | 1 | 4.5 |
| 3 | coin-flip | Make it a six sided dice | spec | pass | 1 | 4.9 |
| 4 | push-ups | Count down from 20 instead | spec | pass | 1 | 6.4 |
| 5 | running-late | Say 10 minutes instead of 5 | spec | pass | 1 | 4.3 |
| 6 | carbonara | Add a last step: serve with black pepper | spec | FAIL: no new text mentions pepper | 1 | 11.5 |
| 7 | shopping-list | Add a menu item that sends the list to my group chat | spec | pass | 1 | 6.7 |
| 8 | push-ups | Count them automatically with the camera | cannot | pass | 1 | 7.1 |

## Totals

- Passed: 7 of 8
- Lint findings on the first answer: 0
- Lint findings left in the final answer: 0
- Needed a repair round: 0
- Median seconds: 5.6

## First-answer errors

Every first answer parsed and passed the validator.
