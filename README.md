# Mneme

English · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Mneme is a fight review tool for FINAL FANTASY XIV. You open an ACT log in your browser and it shows what happened to the party, what you could change yourself, and the exact moment in the fight each answer comes from.

Live site: [mneme.0x148.com](https://mneme.0x148.com)

## How to use it

To see a report before you have a log, open [mneme.0x148.com](https://mneme.0x148.com) and press "Sample log". It opens the report of a made-up log.

With a log of your own:

1. In ACT, find your network logs. The FFXIV plugin writes them as `Network_*.log`, by default under `%APPDATA%\Advanced Combat Tracker\FFXIVLogs`.
2. Open [mneme.0x148.com](https://mneme.0x148.com) and drop one or more files on the page.
3. Check the region and game version of each file. The page works them out from the players' home worlds and the date, and asks you when it is not certain. It needs them to use the right skill data and to tell how far the results were checked.
4. Pick a fight, then a pull. Open a member to see their personal analysis.
5. To show a pull to someone, press Share, choose the pull or the whole log, and send the link. It shows player numbers unless you turn on character names, and the dialog lists the members as the shared page will show them.

## Why it is built this way

After a pull, a player wants answers to three questions: why the pull failed, what they can do better, and where in the fight to look. Four facts about the problem decide the design.

1. Combat logs are personal and large. One night of raiding is a few hundred MB, and the log records the other players too. Mneme reads the file inside your browser, in a background worker, a slice at a time, and the file never leaves your browser. Finished reports stay in this browser until you delete them, with no account, and after the first visit the site works offline. Data leaves your browser only when you press a button that says it sends data. Share uploads one report, encrypted in your browser with a key that exists only in the link, with player numbers instead of names unless you turn character names on. There is no tracking or analytics; the only other site the page contacts is XIVAPI, for game icons.
2. A wrong number is worse than no number. Every analysis was compared line by line with separately written scripts on real logs, and both had to agree exactly. When a value is an estimate, the page says so. When the log lacks the data, the page says what is missing.
3. Game data changes with every patch and region. Recast times, job gauges and buff ids differ between versions. Every data table records the version it came from, the page uses the rules of the version you set, and it only marks a log as verified when its region, game version and ACT plugin version have been checked against real logs.
4. Advice has to be checkable. Each finding says when it happened, what it is based on, and how sure it is, and it links back to that moment on the timeline. Mneme gives no overall score, assigns no blame, and does not claim damage gains it cannot show.

## What you get

- Files and sessions. Open one or more logs. Pulls are grouped by duty and visit, with clear or wipe, the boss HP left at a wipe, and the first clear or the closest wipe.
- Pull overview. DPS with rDPS for party buffs, damage taken, healing and overheal, deaths, raidwide damage and mitigation, and the main events of the fight.
- Timeline. Party or personal damage per second, boss HP, enemy casts, buff windows, deaths and raises, and downtime. Drag across it, or use the keyboard, to pick a time range; the members' DPS then counts only that range.
- Death recap. The hits and heals before each death, HP before each hit, and the statuses the player had.
- Person page. GCD uptime, burst alignment, deaths and the DPS split at the top; one card per kind of problem, each with a time button for every time it happened; a personal timeline that can zoom in on a range; and burst, rotation and damage source tabs. The job checks cover all 21 combat jobs and follow xivanalysis rules.
- Trends. Each boss's pulls side by side as bars, across files, with the phase each wipe ended in.
- Saved reports. A log read to the end is kept as a report in this browser, so you can open it again without the file.
- Share links. Send one pull or a whole log as an encrypted link that expires after 7, 30 or 90 days. Whoever opens it sees the same pages, read-only. "My shares" lists the links you made, so you can delete them sooner.

The interface is in Traditional Chinese, Simplified Chinese, English and Japanese, with light, dark and two retro themes. Players show by character name. One switch replaces names with numbers, for screenshots you want to share. On a phone the switch is in Settings.

## How it works

```
file → byte slices → lines → typed events → fight windows → analyses → report → page
```

- `packages/source-act` decodes ACT network log lines into typed events, splits them into fight windows, and runs every analysis in one pass (`summarizeLog`).
- `packages/combat` holds the format-independent statistics.
- `apps/web` is a Vue 3 app. A Web Worker reads the files and builds the report; the page only renders it, keeps finished reports in IndexedDB, and encrypts a report before sharing it.
- `apps/api` is a small Cloudflare Worker that answers only `/api/`. It stores encrypted shares and deletes them when they expire; it never sees a key.

The core packages are plain TypeScript with no DOM, network or clock access, so each layer can be tested without the others.

## Documentation

| I want to…                                                                 | Start here                                   |
| -------------------------------------------------------------------------- | -------------------------------------------- |
| know where a number comes from, or what leaves my browser                  | [docs/how-it-works.md](docs/how-it-works.md) |
| check whether my region and game version are verified, or verify a new one | [docs/support.md](docs/support.md)           |
| see how each analysis compared with real logs                              | [docs/verification.md](docs/verification.md) |
| change the code, run the checks, or deploy my own copy                     | [docs/development.md](docs/development.md)   |
| change the code with a coding agent                                        | [AGENTS.md](AGENTS.md)                       |

## Development

Requires Node 24 and npm 11.

```sh
npm ci
npm run dev      # local dev server
npm run check    # lint, type checks, tests and production build
```

## License

Mneme's own code is under the [MIT License](LICENSE). Third-party content keeps its own license:

- cactbot, [Apache-2.0](third-party/cactbot/LICENSE): the [job abbreviation table](packages/source-act/src/job-abbreviations.ts) and the [party buff table](packages/source-act/src/party-buffs.ts). Their file headers keep the copyright notice, the source and the changes made.
- xivanalysis, [MIT](third-party/xivanalysis/LICENSE): cooldown, gauge and job rule data.

FINAL FANTASY XIV game data and assets, including action names, icons, recast times and charges, are not covered by the MIT License. See [data sources and asset use](third-party/xivapi/README.md).

© SQUARE ENIX
