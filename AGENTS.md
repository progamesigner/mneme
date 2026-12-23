# Working on Mneme

Mneme helps FINAL FANTASY XIV players understand a pull from their own ACT log, inside their browser. Read README.md for what it promises, then docs/how-it-works.md for how it gets its numbers.

## What good work looks like here

- Players change how they play because of these numbers, so a wrong number does more harm than a missing one. When the log cannot show something, say so on the page rather than filling the gap with a plausible guess.
- The log file never leaves the browser, and anything else leaves only when the person presses a button that says it sends data. Sharing follows that rule: it uploads one report that the browser has already encrypted, without character names unless the person asks for them. Sending data without such a button breaks the promise. A feature that sends data to another site can keep it when the button says what is sent and where, but ask the person you work for before adding one.
- A log records other players too, so a real log reaches other people only when the person it belongs to clearly agrees. For previews, screenshots and tests, synthetic logs show the same pages without anyone's data.
- A player should be able to use a page without reading instructions. When a control needs a paragraph to explain it, change the control, and keep the page's text for what a number means and what the log lacks.
- The site is static files plus one small Worker that stores shares it cannot read, which is why it rarely breaks and costs little to run. Ask before adding anything that runs on a server, costs money per use or has to be looked after.

## How to know a change is right

- `npm run check` runs lint, type checks, every test and the production build. For a bug, first write a test that fails because of it, which shows the bug was understood and is now fixed.
- Before you change an analysis, the report or the share format, read "Rules for changes" in docs/development.md. People already hold saved reports and share links from earlier versions, and those rules say what each kind of change has to prove, including the comparison with real logs whose numbers go in docs/verification.md.
- For anything visible, look at it in a browser as "Browser checks" in docs/development.md describes. "See a sample report" on the home page opens a synthetic log, so you need no file.

## Writing the documentation

- Explain a decision where the next reader will look for it. A rule and its reason go in docs/how-it-works.md, in plain English for players. A code comment explains what the code cannot show, completely, without pointing to a document.
- Write for a reader with no chat history. Progress notes and plans do not belong in the repository, because the code and its tests already record what happened.
