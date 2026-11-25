# Plan: what we are building and in what order

Agreed on 25 Nov 2026. Deadline: **Sun 29 Nov 2026, 19:59 UK time**. Read `CLAUDE.md` first for the working rules. This file is the product and build plan behind the issues.

> **Status, 25 Nov evening:** the build order below is done or in open pull requests. For where things stand now, read `docs/HANDOFF.md`. For how the code works, `docs/ARCHITECTURE.md`. Decisions taken after this plan was written are in `docs/DECISIONS.md`. Three lines below were corrected on 25 Nov, each marked "(corrected)".

## The product in five lines

- One app for the Even G2 glasses that makes other apps. You say what you want and it appears on the lens in seconds.
- For people who can't code. They install only this app: no setup, no AI server of their own.
- Everything can be made by voice on the glasses. The phone page is optional, for fixing and improving an app.
- First users: everyday life. Gym, shopping, cooking, a "running late" message.
- The AI writes a description of the app (data), never code. A checker validates it before it reaches the glasses.

## Decisions (from three independent reviews: feasibility, judge, adversarial critic)

**No generated code.** All three reviews agreed.
- Generated code costs about 6 to 7 half-days against about 4.
- It throws away the tested action interpreter.
- It removes the claim "nothing the AI writes is ever executed", our cleanest point for the safety score.
- One failed run on camera costs more than games would gain.

**We do not promise "anything".**
- A judge exposes that promise with one request, such as a real-time game or "remind me in 10 minutes" (nothing runs when the app is closed).
- OcuClaw, already in the Even Hub store, builds apps and games by asking, but the user must run their own AI agent server. It wins on breadth. We win on setup, speed of first use and safety, which is what the judges score.
- The app accepts any request. It builds what it can. When it cannot, it says why in one line and offers the closest thing it can build. We show that refusal in the demo as a feature.

**Pitch claim:** "Say a small everyday tool and it is on your glasses in seconds. Nothing to install, nothing to code, and it never does anything you did not confirm."

**Breadth grows by evidence.** We run 20 everyday requests through real generation, count which missing block caused each failure, and add blocks in that order.

**No AI-driven page.** A page where the model returns every next screen costs a model call of several seconds per tap, against the 25% fast-action score, and it turns the model into an interpreter that connector text could steer. Its replacement is the AI-filled list: one model call fills a list (recipe steps, a workout, a phrase list), then every tap is instant.

## Judging weights we build against

| Criterion | Weight |
|---|---|
| Usefulness in a real everyday moment, at a glance, hands-free | 30% |
| Read and write: acting is fast, one tap or a short phrase | 25% |
| Technical execution: works end to end, reliable | 20% |
| UX for the small display and voice | 15% |
| Business potential and safety | 10% |

Track 4 (AI Assistants & Work), with Claude at the core, plus the separate Best Telegram integration prize.

## The work

### 1. Real generation first, with the 20-request tally (#1)

- `/generate`: Claude returns a spec as a JSON object in its text (not structured output: the spec has objects with dynamic keys), the server validates it with `validateSpec`, and one repair round feeds the errors back. (corrected)
- Three replies:
  - `{ spec }`
  - `{ question, options }`: at most one clarifying question, with 2 or 3 tap options.
  - `{ cannot, closest }`: the honest refusal, with the closest app it can build.
- `current` in the request edits an existing app, whether spoken or typed on the phone.
- The eval in `server/eval/` records, per request: valid first time, valid after repair, seconds, and which missing block caused a failure.
- Model by measurement: start on the cheapest model, move up only if the pass rate is too low.

### 2. Spec v2, sized by the tally (#14, one contract PR)

The four blocks as built:
- **Timer:** a number state key plus a page `countdown: { key, then? }`. It counts down once a second while that page is open, shown with `{key:mmss}`. It never runs while the app is closed.
- **Tick-off list:** list state (`string[]`), a list container bound with `itemsFrom` (optionally `ticks`, `empty`), and the actions `push`, `tick`, `untick_all`, `remove`.
- **Voice input:** `{ do: 'listen', into, hint? }` stores the wearer's words in a string key. Nothing heard skips the rest of the action list. Real capture was built in #7 (merged in #23). (corrected)
- **Random pick:** `{ do: 'pick', from, into }` (coin flip, dice, pick one for me).

The AI-filled list was dropped: the 20-request tally showed the model writes such content itself at generation time.

Only if the tally ranks them: `if` conditions, `{list[i]}` indexing.

Safety rule in the validator: an `ask_ai` prompt may not reference a state key that a read connector writes into. Text from Telegram or Notion can then never reach a model.

### 3. Voice, saved apps and the phone page (#2, #7, #8, #9, #12, #13)

- **Create by voice:** long press, "Listening", release, "Building", preview. Tap keeps it, swipe asks for a change by voice.
- **`/stt`:** 16 kHz PCM in, text out, provider behind one function.
- **Saved apps:** local storage, listed on the home page, open and delete.
- **Honest refusal and the one question** shown on the glasses.
- **Phone page:** the app list, a plain-language summary of the open app, and a text box "Change this app". Optional by design.

### 4. Zero setup, connectors and locking the server (#4, #5, #15)

- **No sign-up:** the app gets an anonymous device id and secret on first run.
- **Server lock:** every endpoint requires the device secret, CORS is limited to the runtime origin, and there is a per-device daily cap on model and speech calls. Keys live only on the server.
- **Telegram (must):** paired once by sending a short code from the glasses to the bot. Send needs a confirm tap.
- **Notion append (should):** one workspace through an integration token for the hackathon, stated honestly in the README.
- **Calendar:** cut.
- **Hosting:** the server runs locally for the simulator demo. Nothing is hosted.

### 5. Everyday example apps (#16)

1. **Gym set counter:** tap adds a rep, "Save to Notion" with confirm.
2. **Running late:** one tap sends the message through Telegram, after confirm.
3. **Shopping list:** "add milk" by voice, tap ticks an item off.
4. **Carbonara steps:** one page per step, written by the model when it builds the app, turned by swipe. (corrected)

These are regression fixtures. In the video each app is made live by voice, and one request is refused honestly.

## Build order

Two people, each with their own Claude, both working on everything. Take the next unclaimed issue in the session's row.

| Session | Issues |
|---|---|
| Wed 25 evening | #1 real generation and the tally. #2 speech to text. #7 voice capture |
| Thu 26 evening | #14 Spec v2 (sized by the tally). #10 faster redraw. #8 saved apps. #13 refusal on the glasses |
| Fri 27 evening | #15 server lock. #4 Telegram. #5 Notion. #3 run-time AI. #9 edit by voice. #12 phone page. #16 examples. #6 harness |
| Sun 29 until 16:00 | #11 demo and submission. No new features after noon |

**Cut first, in this order:** #5 Notion, #12 phone page, blocks beyond the tally's top two, saved list down to the last app only.

**Never cut:** the validator, create by voice, the honest refusal, the Telegram send, the server lock.

**Stretch, only if Friday ends with everything green:** #17, reminders delivered as a Telegram message from the server, which works with the app closed.

**Not built at all:** generated code, the AI-driven page, images, real-time games, a hosted public backend.

## How we check it works

- `npm run check` (typecheck plus all tests) passes on every PR.
- The 20-request tally from #1 is rerun whenever the prompt or the spec changes.
- Spec v2: a validator test per new block, including one rejected case per limit and the read-connector rule.
- Server lock: 401 without the device secret, 429 over the daily cap.
- Simulator, automated through its HTTP API on port 9898 (#6): open each example, send taps and swipes, assert lit pixels and no console errors.
- End to end in the simulator with the computer's microphone: say a request, the app appears, use it, change it by voice, find it in the saved list, and get one honest refusal.
- Not verified: real glasses, Bluetooth timing and the iOS WebView. The hackathon accepts a simulator-only demo.

## Keys each person needs in `server/.env`

Never committed. `.env.example` lists the names.
- `ANTHROPIC_API_KEY` for generation and run-time AI. Without it, `LLM_PROVIDER=claude-cli` uses a local Claude Code install for development.
- `STT_API_KEY` for speech to text.
- `TELEGRAM_BOT_TOKEN` for the bot.
- `NOTION_TOKEN` for the Notion save.
