# Working on Mneme

Mneme helps FINAL FANTASY XIV players understand a pull from their own ACT log, inside their browser. Read README.md for what it promises, then docs/how-it-works.md for how it gets its numbers.

## What good work looks like here

Players change how they play because of these numbers, so a wrong number does more harm than a missing one. When the log cannot show something, say so on the page rather than filling the gap with a plausible guess.

A log records other players too, so a real log reaches other people only when the person it belongs to clearly agrees. For previews, screenshots and tests, synthetic logs show the same pages without anyone's data.

## How to know a change is right

- `npm run check` runs lint, type checks, every test and the production build.
- For a bug, first write a test that fails because of it. It shows the bug was understood and is now fixed.
- When you change an analysis, compare it with real logs as docs/development.md describes, and put the new numbers in docs/verification.md.
- When you change only the interface or text, the report JSON for the same log should not change at all. If it does, the change touched analysis.
- For anything visible, look at it in a browser at phone width and at desktop width.

## Leaving it better for the next person

- Explain a decision where the next reader will look for it. A rule and its reason go in docs/how-it-works.md, in plain English for players. A code comment explains what the code cannot show, completely, without pointing to a document.
- Write for a reader with no chat history. Progress notes and plans do not belong in the repository; the code, the tests and git history already record what happened.
