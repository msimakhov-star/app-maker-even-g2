# Testing with people: where does a first-time user get stuck?

Two people who do not code, 10 minutes each. The point is not to show the app off. It is to find the exact moments where someone new stops, guesses wrong or gives up, so we fix those before the video.

## Before they sit down (5 minutes, once)

- Start the combined build in the simulator, with the computer's microphone working, and open the phone page next to it.
- Delete every saved app, so each person starts from an empty home screen.
- Ask before you record anything. Record the screen and the voice, never faces. In your notes call them Person A and Person B, no names.
- Keep the filled-in notes on your own computer (for example `~/Documents/Assistant/Research & Competitions/`), not in this repo: the repo goes public.

## What to say (read it, word for word)

> "These are smart glasses that can make small apps when you talk to them. I'm testing the app, not you: if something is confusing, that's the app's fault, and it's exactly what I need to find. Please think out loud, say what you're looking at and what you expect to happen. I won't help during the tasks, but I'll answer every question at the end."

Then the only thing you explain is how the simulator stands in for the glasses, because nobody can guess that part:

> "On real glasses you touch the side of the frame. Here, a click is a tap, scrolling is a swipe, holding the mouse button down is a long press, and a double click is a double tap."

## What NOT to say

- Do not say "hold and speak", "menu", "tap then hold", "change it by voice", "My apps" or any other word that is on the screen. If they have to hear it from you, the screen failed.
- Do not point at the screen, and do not nod or wince when they try something.
- Do not ask "was that easy?" or "did you like it?". Ask what they expected to happen.
- Do not fill a silence. Wait 30 seconds before any hint, and count it as a hint when you give one.

**Hint ladder** (only after 30 seconds stuck, one step at a time, and write down the level):
1. "What would you try next?"
2. "Read me what the screen says."
3. Tell them the one gesture they need. Count the task as failed.

## The five tasks

Read each task as a situation in plain words, never as steps. Start the clock when you finish reading.

| # | Read this to them | What it really tests |
|---|---|---|
| 1 | "Make something that would actually be useful for your day." | Do they find the long press and speak? Do they understand the "Making your app..." wait? |
| 2 | "Add something to it, using only your voice." | Do they find the menu (tap, then hold) on their own? |
| 3 | "Change one thing about it that you'd like to be different." | Change by voice from the menu, or on the phone page. |
| 4 | "Go back to the start. Now find the thing you made." | Double tap to go back, then "My apps". Is the app still there? |
| 5 | "Ask it for something you think glasses can't do." | Do they understand the honest refusal and the "closest app" offer, or do they think it broke? |

## What to watch for

- **Pauses**: every stop longer than 5 seconds. Write what was on the screen at that moment.
- **Their exact words**: quote them, especially "wait", "how do I", "did it work?" and "huh".
- **Wrong tries**: every gesture or phrase that did nothing or did something they did not expect.
- **Speech**: what they said against what the app heard (the app shows what it heard).
- **Reading**: whether they read the hint lines at all ("Menu: tap, then hold", the tip on the waiting screen).
- **Confirm taps**: whether they notice the yes or no screen before anything is sent.

## After the five tasks (2 minutes)

Ask these three, then stop:
1. "Which moment was the most confusing?"
2. "What would you actually use this for?"
3. "From 1 to 10, how likely are you to use it again, and why that number?"

## Results

Fill in one row per task and person. Result: **done** (no hint), **hint N** (the highest hint level used), or **failed**.

| Task | Person | Result | Seconds | Where they got stuck | What they said |
|---|---|---|---|---|---|
| 1 Make something useful | A | | | | |
| 1 Make something useful | B | | | | |
| 2 Add by voice | A | | | | |
| 2 Add by voice | B | | | | |
| 3 Change it | A | | | | |
| 3 Change it | B | | | | |
| 4 Find it again | A | | | | |
| 4 Find it again | B | | | | |
| 5 Something impossible | A | | | | |
| 5 Something impossible | B | | | | |

**Most confusing moment** (their words): A: ............ B: ............
**Would use it for**: A: ............ B: ............
**Use again, 1 to 10**: A: .... B: ....

**What we fix first**: the stuck point that appeared for both people, then the one that needed the highest hint. One fix per stuck point, then retest with a new person if there is time.
