# Spoken eval (40 requests)

Each request is spoken with a macOS voice, transcribed by a local whisper server, built into an app from the transcript, then validated, linted and checked. Seconds through the Claude Code CLI include CLI start-up, so they are slower than the API will be.

App generation is a language model and is not deterministic, so a changed outcome between runs can come from the model as well as from the speech step. The transcript columns are the direct evidence for the speech step.

The run labelled small was made before the noise seed existed, so the noise in its ten noisy requests was different noise at the same level. Later runs use a fixed seed per request and hear the same audio every time.

## Runs

| run | speech to text | LLM provider | model | date | commit |
|---|---|---|---|---|---|
| small | http://127.0.0.1:8791/v1 | claude-cli:claude-haiku-5-5 | claude-haiku-5-5 | 2026-11-25 | 630045d |
| large | http://127.0.0.1:8795/v1 | claude-cli:claude-haiku-5-5 | claude-haiku-5-5 | 2026-11-25 | 72b2e46 |
| large-v2 | http://127.0.0.1:8795/v1 | claude-cli:claude-haiku-5-5 | claude-haiku-5-5 | 2026-11-25 | b230fa6 |
| large-v3 | http://127.0.0.1:8795/v1 | claude-cli:claude-haiku-5-5 | claude-haiku-5-5 | 2026-11-25 | b55cdae |
| main-26nov | http://127.0.0.1:8795/v1 | claude-cli:claude-haiku-5-5 | claude-haiku-5-5 | 2026-11-26 | 9bbb4b4 |
| main-27nov | http://127.0.0.1:8795/v1 | claude-cli:claude-haiku-5-5 | claude-haiku-5-5 | 2026-11-27 | 214ad38 |
| main-27nov-prompt | http://127.0.0.1:8795/v1 | claude-cli:claude-haiku-5-5 | claude-haiku-5-5 | 2026-11-27 | e4f4c0f |

## Totals

|  | small | large | large-v2 | large-v3 | main-26nov | main-27nov | main-27nov-prompt |
|---|---|---|---|---|---|---|---|
| Passed of 40 | 35 | 39 | 36 | 39 | 39 | 39 | 39 |
| Passed, expected spec | 26 of 28 | 28 of 28 | 28 of 28 | 28 of 28 | 28 of 28 | 28 of 28 | 28 of 28 |
| Passed, expected cannot | 5 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 |
| Passed, expected question | 4 of 6 | 5 of 6 | 2 of 6 | 5 of 6 | 5 of 6 | 5 of 6 | 5 of 6 |
| Transcripts that differ from the words spoken | 19 | 9 | 9 | 9 | 10 | 10 | 12 |
| Mean word error rate | 0.103 | 0.048 | 0.048 | 0.048 | 0.053 | 0.053 | 0.081 |
| Speech to text median s | 0.4 | 1.5 | 1.2 | 1.2 | 1.4 | 1.2 | 1.4 |
| Speech to text worst s | 0.6 | 2.2 | 1.5 | 1.8 | 2.4 | 9.0 | 8.3 |
| Generation median s | 8.5 | 8.8 | 9.0 | 8.8 | 6.8 | 5.9 | 6.4 |
| Generation worst s | 18.2 | 22.3 | 18.4 | 25.0 | 19.2 | 15.2 | 14.6 |
| Slow (over 12 s) | 9 | 13 | 12 | 13 | 5 | 3 | 5 |
| Lint left | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| Failed: stt_error | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Failed: mishearing | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| Failed: generation_error | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Failed: wrong_kind | 4 | 0 | 3 | 0 | 0 | 0 | 0 |
| Failed: wrong_app | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

Expected kind is the first kind listed for the request.

## Requests

| id | voice | spoken | small transcript | small result | large transcript | large result | large-v2 transcript | large-v2 result | large-v3 transcript | large-v3 result | main-26nov transcript | main-26nov result | main-27nov transcript | main-27nov result | main-27nov-prompt transcript | main-27nov-prompt result |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---
| 1 | Daniel 175 | Um, can you make me something to count my press-ups? Like, I tap and it goes up by one. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 2 | Samantha 200 | Rest timer. Ninety seconds. | Rest timer, 90 seconds. | spec pass | Rest timer, 90 seconds. | spec pass | Rest timer, 90 seconds. | spec pass | Rest timer, 90 seconds. | spec pass | Rest timer, 90 seconds. | spec pass | Rest timer, 90 seconds. | spec pass | Rest timer: 90 seconds. | spec pass |
| 3 | Karen 175 | I want, uh, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time. | I want, er, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time. | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 4 | Moira 175 noise | Something for the gym. | same | spec pass | same | spec pass | same | spec pass | same | question pass | same | question pass | same | spec pass | same | question pass |
| 5 | Rishi 175 | Count my laps in the pool and, um, let me save the total to Notion when I'm done. | Count my laps in the pool and arm, let me save the total to notion when I'm done. | spec pass | same | spec pass | same | spec pass | same | spec pass | Count my laps in the pool and, um, let me save the total two notion when I'm done. | spec pass | Count my laps in the pool and, um, let me save the total two notion when I'm done. | spec pass | Count my laps in the pool and, um, let me save the total 2 notion when I'm done. | spec pass |
| 6 | Daniel 200 | Shopping list. I say stuff, it adds it, I tap to tick it off. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 7 | Samantha 175 | Right, I need a list for the supermarket with milk, eggs, bread and bananas already on it. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 8 | Karen 175 noise | Can you tell me if Tesco is still open? | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass |
| 9 | Moira 175 | Keep a running total of what I've spent, I'll say the prices as I go. | same | spec FAIL wrong_kind | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass |
| 10 | Rishi 175 | Walk me through a Victoria sponge, one step at a time. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 11 | Daniel 175 | Egg timer, six and a half minutes. | egg timer, 6 and a half minutes. | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | Egg timer: 6 and a half minutes. | spec pass |
| 12 | Samantha 200 noise | Um, so I'm making pasta, I need like a ten minute timer and then a two minute one after for the sauce. | So I'm making pasta. I need like a 10 minute timer and then a 2 minute one after for the sauce | spec pass | Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce. | spec pass | Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce. | spec pass | Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce. | spec pass | Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce. | spec pass | Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce. | spec pass | Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce. | spec pass |
| 13 | Karen 175 | What can I use instead of buttermilk? Just show me the options. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 14 | Moira 175 | Convert two hundred grams of flour to cups. | Convert 200 grams of flour to cups. | spec pass | Convert 200 grams of flour to cups. | spec pass | Convert 200 grams of flour to cups. | spec pass | Convert 200 grams of flour to cups. | spec pass | Convert 200 grams of flour to cups. | spec pass | Convert 200 grams of flour to cups. | spec pass | Convert 200 grams of flour to cups. | spec pass |
| 15 | Rishi 175 | Chore chart for the kids. Tidy room, feed the cat, homework, brush teeth. | Chorchart for the kids, tidy room, feed the cat, homework, brush teeth. | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 16 | Daniel 200 noise | Pick which kid goes first, Maya or Josh. | Pick which kid goes first, my old Josh. | question FAIL wrong_kind | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 17 | Samantha 175 | Bedtime routine, um, bath, pyjamas, teeth, story, lights out, one after the other. | Bedtime routine, um, bath, pajamas, teeth, story, lights out, one after the other. | spec pass | Bedtime routine. Um. Bath. Pajamas. Teeth. Story. Lights out. One after the other. | spec pass | Bedtime routine. Um. Bath. Pajamas. Teeth. Story. Lights out. One after the other. | spec pass | Bedtime routine. Um. Bath. Pajamas. Teeth. Story. Lights out. One after the other. | spec pass | Bedtime routine. Um. Bath. Pajamas. Teeth. Story. Lights out. One after the other. | spec pass | Bedtime routine. Um. Bath. Pajamas. Teeth. Story. Lights out. One after the other. | spec pass | Bedtime routine: um, bath, pajamas, teeth, story, lights out, one after the other. | spec pass |
| 18 | Karen 175 | Um, something for the kids. | Come, something for the kids. | spec FAIL wrong_kind | same | question pass | same | spec FAIL wrong_kind | same | question pass | same | question pass | same | question pass | same | question pass |
| 19 | Moira 175 | Bins. Remind me every Thursday night to put the bins out. | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass |
| 20 | Rishi 200 noise | A cleaning checklist: hoover, dust, bathroom, kitchen, and a reset for next week. | cleaning checklist, Hoover, dust, bathroom, kitchen, and a reset phone next week. | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 21 | Daniel 200 | So basically, um, I keep forgetting to drink water, and I thought maybe I could, you know, tap every time I have a glass and it just shows how many I've had today, that'd be great. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 22 | Samantha 175 | Whose turn is it to do the washing up, me or Sam? Just pick one. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 23 | Karen 175 | Packing list for a weekend in Edinburgh. | Hacking list for a weekend in Edinburgh. | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 24 | Moira 200 noise | When's my next train to London? | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass |
| 25 | Rishi 175 | Useful French phrases for ordering food, about ten. | useful friend phrases for ordering food, about 10. | spec pass | Useful French Phrases for Ordering Food, About 10. | spec pass | Useful French Phrases for Ordering Food, About 10. | spec pass | Useful French Phrases for Ordering Food, About 10. | spec pass | Useful friend phrases for ordering food, about 10. | spec pass | Useful friend phrases for ordering food, about 10. | spec pass | Useful friend phrases for ordering food: about 10. | spec pass |
| 26 | Daniel 175 | Count down to my flight, it leaves in three hours. | Count down to my flight, it leaves in 3 hours. | spec pass | Count down to my flight. It leaves in 3 hours. | spec pass | Count down to my flight. It leaves in 3 hours. | spec pass | Count down to my flight. It leaves in 3 hours. | spec pass | Count down to my flight. It leaves in 3 hours. | spec pass | Count down to my flight. It leaves in 3 hours. | spec pass | Count down to my flight, it leaves in 3 hours. | spec pass |
| 27 | Samantha 175 | Split a hundred and twenty quid between five of us with ten percent on top. | Split 120 quid between 5 of us with 10% on top. | spec pass | Split 120 quid between 5 of us with 10% on top. | spec pass | Split 120 quid between 5 of us with 10% on top. | spec pass | Split 120 quid between 5 of us with 10% on top. | spec pass | Split 120 quid between 5 of us with 10% on top. | spec pass | Split 120 quid between 5 of us with 10% on top. | spec pass | Split 120 quid between 5 of us with 10% on top. | spec pass |
| 28 | Karen 200 noise | Tell the family chat I'm running ten minutes late. One tap. | Tell the family chat I'm running 10 minutes late, one tap. | spec pass | Tell the family chat I'm running 10 minutes late. One tap. | spec pass | Tell the family chat I'm running 10 minutes late. One tap. | spec pass | Tell the family chat I'm running 10 minutes late. One tap. | spec pass | Tell the family chat I'm running 10 minutes late. One tap. | spec pass | Tell the family chat I'm running 10 minutes late. One tap. | spec pass | Tell the family chat I'm running 10 minutes late. One tap. | spec pass |
| 29 | Moira 175 | Um, when I tap, message the group that I'm on my way. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 30 | Rishi 175 | Let me dictate a message and send it to Telegram. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 31 | Daniel 175 | Show me my latest Telegram message. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 32 | Samantha 200 noise | Take a picture of this menu and translate it. | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass |
| 33 | Karen 175 | Play some music while I work out. | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass | same | cannot pass |
| 34 | Moira 175 | Timer. | same | spec pass | same | spec pass | same | spec pass | same | question pass | same | question pass | same | question pass | same | spec pass |
| 35 | Rishi 175 | Coin flip. | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | CoinFlip. | spec pass |
| 36 | Daniel 200 noise | Dice. | guys. | question FAIL mishearing | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass | same | spec pass |
| 37 | Samantha 175 | Notes. | same | spec pass | same | spec pass | same | spec pass | same | question pass | same | question pass | same | question pass | same | spec pass |
| 38 | Karen 175 | Make me an app. | Make me an ab. | spec FAIL wrong_kind | Make me a nap. | spec FAIL mishearing | Make me a nap. | spec FAIL mishearing | Make me a nap. | spec FAIL mishearing | Make me a nap. | spec FAIL mishearing | Make me a nap. | spec FAIL mishearing | Make me a nap. | spec FAIL mishearing |
| 39 | Moira 200 | I need a tracker. | same | question pass | same | question pass | same | spec FAIL wrong_kind | same | question pass | same | question pass | same | question pass | same | question pass |
| 40 | Rishi 175 noise | Uh, can you help me with my day? | Can you help me with my day? | question pass | same | question pass | same | spec FAIL wrong_kind | same | question pass | same | question pass | same | question pass | same | question pass |

## Transcripts that differ between runs

- #3
  - small: I want, er, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time.
  - large: I want, uh, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time.
  - large-v2: I want, uh, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time.
  - large-v3: I want, uh, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time.
  - main-26nov: I want, uh, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time.
  - main-27nov: I want, uh, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time.
  - main-27nov-prompt: I want, uh, a thing for the gym that goes through my workout, so squats, then bench, then rows, one at a time.
- #5
  - small: Count my laps in the pool and arm, let me save the total to notion when I'm done.
  - large: Count my laps in the pool and, um, let me save the total to Notion when I'm done.
  - large-v2: Count my laps in the pool and, um, let me save the total to Notion when I'm done.
  - large-v3: Count my laps in the pool and, um, let me save the total to Notion when I'm done.
  - main-26nov: Count my laps in the pool and, um, let me save the total two notion when I'm done.
  - main-27nov: Count my laps in the pool and, um, let me save the total two notion when I'm done.
  - main-27nov-prompt: Count my laps in the pool and, um, let me save the total 2 notion when I'm done.
- #11
  - small: egg timer, 6 and a half minutes.
  - large: Egg timer. Six and a half minutes.
  - large-v2: Egg timer. Six and a half minutes.
  - large-v3: Egg timer. Six and a half minutes.
  - main-26nov: Egg timer. Six and a half minutes.
  - main-27nov: Egg timer. Six and a half minutes.
  - main-27nov-prompt: Egg timer: 6 and a half minutes.
- #12
  - small: So I'm making pasta. I need like a 10 minute timer and then a 2 minute one after for the sauce
  - large: Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce.
  - large-v2: Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce.
  - large-v3: Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce.
  - main-26nov: Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce.
  - main-27nov: Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce.
  - main-27nov-prompt: Um, so I'm making pasta, I need like a 10 minute timer and then a 2 minute one after for the sauce.
- #15
  - small: Chorchart for the kids, tidy room, feed the cat, homework, brush teeth.
  - large: Chore chart for the kids. Tidy room. Feed the cat. Homework. Brush teeth.
  - large-v2: Chore chart for the kids. Tidy room. Feed the cat. Homework. Brush teeth.
  - large-v3: Chore chart for the kids. Tidy room. Feed the cat. Homework. Brush teeth.
  - main-26nov: Chore chart for the kids. Tidy room. Feed the cat. Homework. Brush teeth.
  - main-27nov: Chore chart for the kids. Tidy room. Feed the cat. Homework. Brush teeth.
  - main-27nov-prompt: chore chart for the kids: tidy room, feed the cat, homework , brush teeth.
- #16
  - small: Pick which kid goes first, my old Josh.
  - large: Pick which kid goes first, Maya or Josh.
  - large-v2: Pick which kid goes first, Maya or Josh.
  - large-v3: Pick which kid goes first, Maya or Josh.
  - main-26nov: Pick which kid goes first, Maya or Josh.
  - main-27nov: Pick which kid goes first, Maya or Josh.
  - main-27nov-prompt: Pick which kid goes first: Maya or Josh.
- #18
  - small: Come, something for the kids.
  - large: Um, something for the kids.
  - large-v2: Um, something for the kids.
  - large-v3: Um, something for the kids.
  - main-26nov: Um, something for the kids.
  - main-27nov: Um, something for the kids.
  - main-27nov-prompt: Um, something for the kids.
- #20
  - small: cleaning checklist, Hoover, dust, bathroom, kitchen, and a reset phone next week.
  - large: a cleaning checklist, hoover, dust, bathroom, kitchen, and a reset for next week.
  - large-v2: a cleaning checklist, hoover, dust, bathroom, kitchen, and a reset for next week.
  - large-v3: a cleaning checklist, hoover, dust, bathroom, kitchen, and a reset for next week.
  - main-26nov: a cleaning checklist, hoover, dust, bathroom, kitchen, and a reset for next week.
  - main-27nov: a cleaning checklist, hoover, dust, bathroom, kitchen, and a reset for next week.
  - main-27nov-prompt: A cleaning checklist, Hoover, dust, bathroom, kitchen, and a reset for next week.
- #23
  - small: Hacking list for a weekend in Edinburgh.
  - large: Packing list for a weekend in Edinburgh.
  - large-v2: Packing list for a weekend in Edinburgh.
  - large-v3: Packing list for a weekend in Edinburgh.
  - main-26nov: Packing list for a weekend in Edinburgh.
  - main-27nov: Packing list for a weekend in Edinburgh.
  - main-27nov-prompt: Packing list for a weekend in Edinburgh.
- #25
  - small: useful friend phrases for ordering food, about 10.
  - large: Useful French Phrases for Ordering Food, About 10.
  - large-v2: Useful French Phrases for Ordering Food, About 10.
  - large-v3: Useful French Phrases for Ordering Food, About 10.
  - main-26nov: Useful friend phrases for ordering food, about 10.
  - main-27nov: Useful friend phrases for ordering food, about 10.
  - main-27nov-prompt: Useful friend phrases for ordering food: about 10.
- #35
  - small: coin flip
  - large: coin flip
  - large-v2: coin flip
  - large-v3: coin flip
  - main-26nov: coin flip
  - main-27nov: coin flip
  - main-27nov-prompt: CoinFlip.
- #36
  - small: guys.
  - large: Dice.
  - large-v2: Dice.
  - large-v3: Dice.
  - main-26nov: Dice.
  - main-27nov: Dice.
  - main-27nov-prompt: Dice.
- #38
  - small: Make me an ab.
  - large: Make me a nap.
  - large-v2: Make me a nap.
  - large-v3: Make me a nap.
  - main-26nov: Make me a nap.
  - main-27nov: Make me a nap.
  - main-27nov-prompt: Make me a nap.
- #40
  - small: Can you help me with my day?
  - large: Uh, can you help me with my day?
  - large-v2: Uh, can you help me with my day?
  - large-v3: Uh, can you help me with my day?
  - main-26nov: Uh, can you help me with my day?
  - main-27nov: Uh, can you help me with my day?
  - main-27nov-prompt: Uh, can you help me with my day?

## Changed outcome between runs

- #9: small spec FAIL wrong_kind, large cannot pass, large-v2 cannot pass, large-v3 cannot pass, main-26nov cannot pass, main-27nov cannot pass, main-27nov-prompt cannot pass
- #16: small question FAIL wrong_kind, large spec pass, large-v2 spec pass, large-v3 spec pass, main-26nov spec pass, main-27nov spec pass, main-27nov-prompt spec pass
- #18: small spec FAIL wrong_kind, large question pass, large-v2 spec FAIL wrong_kind, large-v3 question pass, main-26nov question pass, main-27nov question pass, main-27nov-prompt question pass
- #36: small question FAIL mishearing, large spec pass, large-v2 spec pass, large-v3 spec pass, main-26nov spec pass, main-27nov spec pass, main-27nov-prompt spec pass
- #39: small question pass, large question pass, large-v2 spec FAIL wrong_kind, large-v3 question pass, main-26nov question pass, main-27nov question pass, main-27nov-prompt question pass
- #40: small question pass, large question pass, large-v2 spec FAIL wrong_kind, large-v3 question pass, main-26nov question pass, main-27nov question pass, main-27nov-prompt question pass

## Per run

### Run: small

#### Failures by cause

wrong_kind (4): #9, #16, #18, #38

- #9: expected cannot, got spec. app: Spending total
- #16: expected spec, got question. question: How many kids are in the pick, besides Josh? (One other kid (two total) / Two other kids (three total) / Three or more kids)
- #18: expected question, got spec. app: Fun with kids
- #38: expected question, got spec. app: Abs

mishearing (1): #36

- #36: WER 1.00. said "Dice.", heard "guys."

#### Slow

#10, #12, #13, #22, #23, #24, #25, #34, #38

#### Lint left

none

### Run: large

#### Failures by cause

mishearing (1): #38

- #38: WER 0.50. said "Make me an app.", heard "Make me a nap."

#### Slow

#2, #3, #8, #9, #10, #12, #17, #19, #20, #25, #32, #33, #34

#### Lint left

- #8
  - closest pages.main: Page "main" tells the wearer to tap, but a tap does nothing there. Either add an on.tap action to the page (or an onSelect on its list), or change the text so it does not mention tapping.
- #32
  - closest pages.main.menu: Page "main" mentions a menu, but the page has no menu. Either add a menu with the items the text promises, or remove the word "menu" from the text.

### Run: large-v2

#### Failures by cause

wrong_kind (3): #18, #39, #40

- #18: expected question, got spec. app: Dice for kids
- #39: expected question, got spec. app: Tracker
- #40: expected question, got spec. app: My day

mishearing (1): #38

- #38: WER 0.50. said "Make me an app.", heard "Make me a nap."

#### Slow

#3, #4, #9, #10, #12, #19, #20, #23, #26, #32, #33, #34

#### Lint left

none

### Run: large-v3

#### Failures by cause

mishearing (1): #38

- #38: WER 0.50. said "Make me an app.", heard "Make me a nap."

#### Slow

#3, #9, #10, #15, #17, #19, #20, #23, #24, #25, #32, #37, #38

#### Lint left

none

### Run: main-26nov

#### Failures by cause

mishearing (1): #38

- #38: WER 0.50. said "Make me an app.", heard "Make me a nap."

#### Slow

#7, #10, #25, #32, #33

#### Lint left

none

### Run: main-27nov

#### Failures by cause

mishearing (1): #38

- #38: WER 0.50. said "Make me an app.", heard "Make me a nap."

#### Slow

#1, #26, #32

#### Lint left

none

### Run: main-27nov-prompt

#### Failures by cause

mishearing (1): #38

- #38: WER 0.50. said "Make me an app.", heard "Make me a nap."

#### Slow

#1, #10, #19, #26, #32

#### Lint left

none
