# Mneme handoff

Start here after a context reset. Use this worktree, not the empty main checkout.
Read docs/product.md for scope, docs/architecture.md for contracts and docs/support.md for verified regions and versions. No chat history is required.
Inspect git status before editing. Preserve uncommitted files. Use npm workspaces and the root lockfile.
Do not upload logs, publish, deploy, or push without a request.

## Current checkpoint

- packages/combat exposes summarize over normalized synthetic damage. Its immutable result uses a shared time denominator.
- apps/web reads one ACT log in a Web Worker (report.worker.ts, FileReaderSync, 4 MiB slices, progress, cancel) and shows each window's players
  as anonymous numbers with job abbreviation, share and DPS (report.ts buildReport). No preferences are stored. Details: docs/architecture.md.
- Speed: buildReport uses summarizeLog (fast-summary.ts), which yields exactly the items of summarizeWithJobs over decodeActEvents(summaryKinds)
  but reads well-formed in-window 21/22 lines straight from bytes; anything else falls back to the general decoder. Remote browser medians
  0.60, 0.67, 1.28 s for 86, 75, 356 MB (was 5.4, 4.8, 8.4 s); Node about 0.3 s per 100 MB. Checks: 300 random logs x random splits in tests;
  private/fast-check.mjs deep-equals every summarizeLog item with decodeOnly, and job results with summarizeWithJobs, on the three logs
  (0 mismatches at 64 KiB and 4097 B); the browser report JSON hash equals Node's.
- packages/source-act (envelope.ts, events.ts) decodes UTF-8 ACT network log lines into immutable records and diagnostics.
  decodeActStream yields records and diagnostics one at a time; decodeAct collects them and decodeActEvents adds typed events.
  Envelope: physical line numbers, byte offsets, timestamp strings including offsets, kinds and input order are preserved.
  Recognized kinds are 00, 01, 03, 11, 20, 21, 22, 24, 25, 26, 30, 33 and 260 (249/253 are read only by readHeader, as raw records); other kinds are retained as raw with unknown-record-type.
  Typed: only 01 ChangeZone (hex zone id, name) and 260 InCombat (four 0/1 flags); the checksum stays opaque.
  Fields that do not match the documented layout stay raw with an invalid-fields diagnostic. Source is in docs/architecture.md.
- packages/source-act/src/encounters.ts: windowEncounters turns typed events into encounter windows one at a time.
  Opens at 260 inGameCombat 1, closes at 260 with 0 or at an intervening 01. Rules and diagnostics are in docs/architecture.md.
- decodeActEvents also types 21 NetworkAbility and 22 NetworkAOEAbility as action-effect (ids, names, action id, sequence,
  targetIndex/Count, effects). Damage effects (flags low byte 03/05/06) carry decoded damage, critical and directHit; other effect
  types keep raw flags/value. Layout, rules and diagnostics are in docs/architecture.md.
- packages/source-act/src/attribution.ts: attributeActionEffects shares windowEncounters' state machine (scanEncounters) and tags
  each action-effect with the window open at its line (undefined outside any window). No player, pet or summon attribution.
- Synthetic tests cover every two-chunk byte split and fixed chunk size, split CRLF, unterminated lines,
  malformed timestamps, unknown kinds, invalid UTF-8 recovery, BOM offsets, reused reader buffers,
  stream-equals-whole decoding, lazy reading and typed/invalid 01 and 260 lines.
- packages/source-act/src/ownership.ts: playerDamage turns attributed action-effects into one row per damage effect.
  Player = id prefix 10 (LogGuide Object ID; every 10 actor in 03 has a job). A non-player source with a 10 owner (21/22 field 45,
  ActionEffect.ownerId) is credited to the owner (viaOwner). Targets with a 10 prefix are friendly fire and dropped. Other targets count as enemies.
  Rules, sources and diagnostics are in docs/architecture.md.
- npm run check passes inside the Bash sandbox: Biome, all three workspace typechecks, 278 tests (182 source-act, 17 combat, 79 web) and the Vite build.
  biome.json skips sandbox placeholder files (.claude, .idea, .mcp.json, .vscode). Signing and pushing still need to run outside it.
  For isolated input tests use npm test -w @review/source-act.
- User-provided facts (not inferred from the logs): the three logs in ignored private/ are from the Traditional Chinese
  (Taiwan) server, game version 7.3, ACT plugin 3.0.3.7 (517 MB, 4.83M lines, CRLF, no BOM, valid UTF-8).
- Verified on those logs: every line decodes to one record. An independent Python line scanner matched line, byte offset,
  kind, timestamp, field count and a CRC of the fields for every record. Streaming the same logs matched it with 0 mismatches
  and peak RSS (VmHWM, 64 KiB chunks, including reading the expectation file) of 320, 245 and 197 MB, against 2.6 GB for decodeAct.
- Typed 01/260 verified: a separate regex-based Python script (not sharing code) wrote line, offset, zone id and flags
  for all 01/260 lines (34+12+9 zones, 138+99+73 combat lines). decodeActEvents matched in order with 0 mismatches
  and 0 invalid-fields, at 64 KiB and 4097 B chunks. Every other line was raw. Names and timestamps were not compared.
- Encounters verified: a separate Python script (private/encounters-expect.py, no shared code) wrote start/end line, both
  timestamp strings, zone id and end reason for every window. windowEncounters matched in order with 0 mismatches at 64 KiB
  and 4097 B chunks: 61, 12 and 9 windows, all ended by combat-ended, plus 2, 1 and 1 combat-end-without-start.
  In these logs 260 lines also fire when only the ACT flag changes, so repeats with gameChanged 0 are normal and silent.
  No window was cut by a zone change or left open, so those two paths are covered by synthetic tests only.
  Zone names were not compared.
- Action effects verified: private/damage-expect.py (regex and string decoding, no shared code) wrote one row per 21/22 line:
  line, offset, kind, anonymous source and target tokens, action id, index/count, every effect with damage and flags, window start line;
  plus per-window hit count, damage-effect count and damage sum. attributeActionEffects matched in order with 0 mismatches at 64 KiB and
  4097 B chunks: 21305, 52457 and 45823 hits, 0 invalid-fields; 1178, 618 and 250 hits fall outside any window. Peak RSS about 90 MB.
  Observed, not documented: 363, 1447 and 1388 targetless E0000000 lines carry targetIndex 0 and targetCount 0; they are accepted.
  The check proves the decoder follows the documented rules, not that the numbers equal in-game damage.
- Player attribution verified: private/ownership-expect.py (own window machine, own damage decode, no shared code) wrote one row per credited
  damage effect plus per-window per-player totals. playerDamage matched in order with 0 mismatches at 64 KiB and 4097 B chunks:
  13103, 30294 and 25710 credited effects (102, 506, 547 via owner), 32, 8 and 8 players; 24 friendly-fire effects in 1207 and none in the others.
  A corrupted expectation row is reported as 1 mismatch. Owner field and 03 ownerId agree on all 2058 owned lines; see private/attribution-research.md.
- The 50 empty windows of the 1207 log are not a splitting bug: they lie in three zones that have no 21/22 lines at all and ACT's own combat flag stays 0.
- Summaries wired: timestampMs (source-act/src/time.ts) converts ISO strings to epoch ms by instant, truncating fractions to 3 digits;
  combatInput adapts playerDamage and windows to combat's WindowInput; summarizeWindows (combat) runs summarize per window over [start,end] ms (end inclusive; denominator end-start).
  source-act now depends on @review/combat, not the reverse. Windows without damage rows come out as no-skill-data; unterminated or
  zero-length ones as invalid. Decisions are in docs/architecture.md.
- Summaries verified: private/summarize-expect.py (own window machine, own damage decode, own ISO parse, no shared code) wrote per window
  start/end ms and status, per player damage and DPS, and window totals. summarizeWindows matched in order with 0 mismatches at 64 KiB and 4097 B
  chunks: 61, 12 and 9 windows (50 no-skill-data in the 1207 log, none elsewhere), 200, 96 and 72 player rows, 0 diagnostics. A corrupted
  expectation is reported as 1 mismatch and a +1 ms timestamp mutant as 10. Peak RSS (VmHWM, includes the expectation file) 72-83 MB for all six runs.
  Run: python3 -I private/summarize-expect.py, then bundle private/summarize-check.mjs with esbuild and run it with node (no tsx here).
  Tolerance: rows owned by a window by line count if stamped in [start, end+500 ms] (END_GRACE_MS, combat); the denominator stays end-start; rows after the end line never count.
  Reason: the end 260 stamp is back-dated (max 486 ms seen; 17, 0 and 1 damage rows were 44-317 ms later than it). Rerun: 0 mismatches at 64 KiB and 4097 B on all three logs;
  expectation with grace 0 gave 26/0/2 mismatches (1207/1210/1211), grace 316 gave 5 on 1207, a corrupted row 1. Both 17 and 1 rows are now counted. T=500 covers the max observed, it is not derived from a distribution (18 rows, 6 windows).
- Gaps: status and MP effects inside 21/22 stay raw (heals are decoded for recaps); the percentage byte of damage is not read.
  Source and target are object ids; 40-prefix targets are assumed hostile (no friendly NPC case observed or documented). The id-prefix rule comes from
  a LogGuide for plugin 3.0.2.7 and the 3.0.3.7 logs, not from plugin source.
  Zone id meanings are not mapped. Windows live in source-act until a standard event contract exists. The roadmap is not a list of shipped features.

- Job labels: decodeActEvents types 03 AddCombatant (id, name, jobId, ownerId; 20 fields, else raw + invalid-fields). attributeActionEffects passes them as
  combatant items; createJobTable keeps the latest nonzero job per 10-prefix id (size <= players seen); summarizeWithJobs (source-act/src/jobs.ts) adds job (number or "unknown")
  and abbreviation to every summarizeWindows row using the 03 lines up to the window's end line. Verified with private/jobs-expect.py (own regex, tokens P<n>) and jobs-check.mjs:
  0 mismatches at 64 KiB and 4097 B, every credited player (200, 96, 72 rows) had a job; unknown is synthetic-only. A corrupted job and a corrupted abbreviation each gave 1 mismatch.
- Abbreviations: source-act/src/job-abbreviations.ts is cactbot nameToJobEnum codes 1-43 (Apache-2.0, commit 36b206c78a6615bbedfaa9e0b74be24e0d2a9175, retrieved 2026-12-14;
  license in third-party/cactbot/LICENSE, no NOTICE file in that commit). The expectation script parses its own copy of util.ts (private/cactbot-util.ts). The three logs credit
  20 job codes and all map (0 unknown rows, 0 unknown-job-code diagnostics); a code outside the table shows "unknown" and emits unknown-job-code once per window (synthetic tests only).
  The private ClassJob.tc.csv abbreviation column agrees with cactbot for codes 1-42 (private check; 43 has none there). No zh-TW names are in the repo; they wait for 1.1.

- Status events: decodeActEvents types 26 as status-add and 30 as status-remove (effectId, name, duration or undefined, source/target ids and
  names, count, checksum; 11 fields, hex ids and count, else raw + invalid-fields). Verified with private/status-expect.py and status-check.mjs:
  0 mismatches at 64 KiB and 4097 B (26/30 filter) and unfiltered 64 KiB on all three logs (49660, 46731, 20295 lines, 0 invalid-fields);
  a corrupted count gives 1 mismatch. Max HP fields are not read. Details: docs/architecture.md.

- Status uptime: statusUptime (source-act/src/status-uptime.ts) yields per closed window one row per player (10 prefix) and effect: uptime ms and
  share of the window. Segments per (source, player, effect), capped at the latest 26 time + duration; rules in docs/architecture.md.
  Verified with private/status-uptime-expect.py and uptime-check.mjs: 0 mismatches at 64 KiB and 4097 B on all three logs (61/12/9 windows,
  2365/4505/3301 rows); a corrupted row gives 1, and three code mutants give 1002, 11 and 4516 mismatches.

- Report uptime: summarizeLog also yields uptime items equal to statusUptime(decodeActEvents(chunks, reportKinds)), reading 26/30 from bytes.
  buildReport adds party buff columns (cactbot buff_tracker partyOnly gainEffect ids, party-buffs.ts) and, per player, every status's share;
  the page shows the columns and expands a player on click. Real logs: 0 mismatches (both streams, 64 KiB and 4097 B); damage JSON unchanged.
  Remote browser medians 0.80, 0.69, 2.29 s (0.92, 0.92, 0.64 s per 100 MB) on a browser slower than at the earlier measurement.

- Party members and merged buffs (user decision): decodeActEvents types 11 as party-list; a window's members are the list at its start plus every
  list inside it (partyTracker, combat-input.ts); members without damage get a 0 row (combat summarize members). statusUptime(items, groups) adds
  per-player group rows (union across a group's ids); the report merges embolden 511+4D7 into one column by default, a checkbox splits by id,
  and the player detail always shows raw ids. Real logs: 0 zero-damage members and no player with both embolden ids in one window, so those
  paths are synthetic-only; jobs-expect.py (with own 11 rule) and status-uptime-expect.py (G rows) give 0 mismatches at 64 KiB and 4097 B.
  Report JSON without mergedBuffs equals the previous hashes. Remote browser medians 0.74, 0.63, 1.62 s (0.86, 0.83, 0.46 s per 100 MB).

- Deaths: decodeActEvents types 25 as death; playerDeaths (deaths.ts) gives one row per player 25 line: the open window, else the last closed window
  if stamped <= end + 5000 ms (DEATH_GRACE_MS, afterEnd), else none. Reason: 25 comes 2.05-3.85 s after the last hit (observed); wipes put 7/42/36 deaths after the end 260.
  summarizeLog yields the same rows as death items; the report lists deaths per window (time, player number, job, source, after-end tag) and a death column.
  Verified with private/deaths-expect.py and deaths-check.mjs: 0 mismatches, general and fast paths, 64 KiB and 4097 B (27/86/46 inside, 7/42/36 after end, 1/1/0 outside);
  a corrupted afterEnd gives 1. Grace 4-60 s gives the same rows; 2 s drops 2 in 1210. Report JSON without deaths equals the previous hashes.
- Death recap: each PlayerDeath carries recap entries (21/22 on the player with damage or heal, 24 DoT/HoT) since its previous death, stamped >= death - 15 s,
  last 30. decodeActEvents now decodes heal effects (type 04, damage encoding), target HP fields 22/23 (before the effect) and 24 as periodic.
  summarizeLog reads player-target 21/22 and 24 from bytes. Verified: deaths-expect.py recap rows, 0 mismatches both paths, 64 KiB and 4097 B (199/838/614 entries);
  a corrupted HP gives 1; seven fast-path mutants fail tests. Report JSON without deaths still equals the old hashes. Node is 10-30% slower (about +0.1 s per log).
  The page expands each death into a table (offset, action, source, damage/heal, HP before) and bolds hits >= HP (30/34, 113/128, 73/82 deaths have one).
  Gaps: death time is the 25 stamp; 37 effect-result lines (HP after) are not read; mitigation statuses are not shown in the recap.

- Taken and healing (user decisions: HoT listed per window, not per healer; raw heal amounts with overheal): takenAndHealing (healing.ts) per closed window:
  taken = enemy 21/22 damage figures + DoT on the player; healing = heals cast by a player or its pet (owner), any target; hot = HoT on players.
  Lines count by window line and stamp in [start, end+500]. summarizeLog yields healing items from the fast path. Report rows get taken/healing, windows hot;
  the page adds two columns and a HoT note. Verified with private/healing-expect.py and healing-check.mjs: 0 mismatches both paths, 64 KiB and 4097 B
  (185/96/72 rows); a corrupted row gives 1; report totals equal the script's. 24 amounts are hex (two thirds contain A-F); a 24 line sums all DoT/HoT on its target.
  Overheal (estimate): overhealOf = heal above maxHp - hp of the same 21/22 line (before the effect); unknown HP gives 0. Rows carry overheal, the page
  shows its share. healing-expect.py has the column: 0 mismatches both paths. Against 37 HP-after lines: estimated effective 45-47% vs observed 42-45%.
  Gaps: shields and mitigation; 37 lines are only a private cross-check.

- Timeline: seriesWindows (combat/series.ts) gives per summarized window damage per actor per 1 s bucket over the same rows and range as summarize
  (grace rows go to the last bucket; bucket sums equal summary rows, random test). summarizeLog tees its window inputs into seriesTracker (series items).
  The report adds series (team total, players by number); DamageTimeline.vue draws at most 150 bars of DPS (binSeries), team or one player, with death markers
  that open the recap. Verified with private/series-expect.py and series-check.mjs: 0 mismatches both paths, 64 KiB and 4097 B; a corrupted bucket gives 1.
  Gaps: no boss casts, buff bands or range selection yet.

- Groups and outcomes: decodeActEvents types 33 as director. encounterOutcomes (outcomes.ts) gives per window zone, visit (last 01 line before the start)
  and clear/wipe/unknown from LogGuide 33 signals (victory 40000003/2; fade out 40000005, fade in 4000000F). Signals logged while the window is open count
  (victory comes 12-47 lines before the back-dated end 260); without one, a 260-ended window waits for a signal stamped <= end + 10 s. summarizeLog yields
  outcome items; the report adds zone/visit/outcome and groupWindows; the page groups by visit, tags results and folds stays without damage data.
  Verified with private/outcomes-expect.py and outcomes-check.mjs: 0 mismatches all paths, 64 KiB and 4097 B; 3c/2w/56u, 12w, 7w/2c. The wait path is synthetic-only.
  Gaps: no progress (boss HP at wipe), no multi-file import, no manual zone or version correction.

- Wipe progress: bossProgress (progress.ts) per window: main target = enemy (40) hit by a player or player pet with the largest max HP on its
  last line (ties: first seen); its last logged HP (before that hit). summarizeLog reads it from bytes (progress items); the report adds progress on
  summarized windows and groupWindows bestWipe; the page shows remaining % on wipe tags, the group's best and the main target.
  Verified with private/progress-expect.py and progress-check.mjs: 0 mismatches all paths, 64 KiB and 4097 B (11/12/9 windows). About 10% slower in Node.
  Gaps: multi-boss or id-changing phases may pick a dead target (not seen in these logs); HP is before the last hit.
  BossProgress.curve: main target HP per second (last line of each second, carried forward; same [start, end+500] rule as series); the timeline
  draws it as a white line. progress-expect.py checks it: 0 mismatches all paths, 64 KiB and 4097 B (13058 seconds); a corrupted value gives 1.

- Multi-file import: readHeader (header.ts) reads the first 64 KiB: ACT record count, invalid lines, plugin version (253), language and region (249, last wins).
  The worker takes a batch of files plus the player map, skips files whose header has no more records than invalid lines, and posts each report as it finishes.
  buildReport(chunks, players) shares numbers across files; groupFiles groups per file and sorts by start. The page adds files, skips duplicates, stops reading
  (keeping finished files), clears, and offers manual region and game version fields (memory only, not used by the analysis yet).
  Verified: three logs give plugin 3.0.3.7, regions Global/TC/TC; shared numbering is a pure relabel (0 conflicts, JSON equal after relabel; 36 players in all).

- Casts and skills: playerCasts (casts.ts) lists per closed window every 21/22 cast by a player or its pet (owner credited): index 0 starts a cast, later lines of
  the same source with index > 0 and the same hex sequence join it; lines count by window line and stamp in [start, end+500]. summarizeLog yields casts items;
  report rows carry skills (per action and pet flag: casts, damage, heal); the expanded player shows a skill table. Verified with private/casts-expect.py and
  casts-check.mjs: 0 mismatches both paths, 64 KiB and 4097 B; per-player cast damage equals the summary rows. Gap: GCD/oGCD and recast need an action data source.

- Combo flag: PlayerCast.combo = a counted line has effect type 1B with bit 0x100 (observed: broken combo steps lack it and get no gauge
  effect 3E). casts-expect.py combo column: 0 mismatches all paths, 64 KiB and 4097 B (1498/3229/2023).
- Job gauges (user decision: all 21 jobs): simulateGauges (gauges.ts) replays a player's casts, statuses and deaths through job-gauges.ts rules
  (xivanalysis 7.3 gauge modules; own Aetherflow and AST cards); SkillRow carries per-cast combo and hit. BRD, DNC, MNK chakra and other random or
  shield-based gauges are not rebuilt and the page says why. Status checks include the span end (a consumed status ends at the cast's stamp).
  The personal track draws a step line per gauge with waste dots; the personal view lists generated, spent, wasted and shortfall.
  Cross-check (private/gauge-3e-check.py, gauge-3e-model.mjs): effect 3E carries the nominal gain; on the level-cap log 1211 every gain trigger of
  WAR, MCH, RDM, RPR, BLM, SGE, WHM matches 3E except 1 cast, and 3 of 1966 RDM gains were halved by the model only. 1207 is level-synced, where
  the level-100 rules do not hold.
- Synced level: decodeActEvents types the 03 level (field 4, synced level in synced duties); JobRow/ReportRow.level = latest before the window end.
  Below 100 playerGauges returns no tracks and says why; the personal header shows 同步 N 級. jobs-expect.py level column: 0 mismatches at 64 KiB
  and 4097 B (1207: 192 of 200 rows synced at 50/60; 1210/1211 all 100).
- Empty sections: every v-if/v-else branch in App.vue and DamageTimeline.vue names the missing data; timelineGaps (report.ts) lists
  timeline rows left out and why (HP line, enemy casts, untargetable spans, party buffs; for a player casts, statuses, gauges);
  repeat picks of the same file say how many were skipped. Checked in the remote Chrome with the synthetic log.
- Enemy casts: decodeActEvents types 20 as cast-start (12 fields; castMs from seconds). castBars (cast-bars.ts) lists 20 lines per closed window (line inside,
  stamp in [start, end+500]); summarizeLog decodes them (bars items). Report windows carry enemyCasts; the timeline draws merged cast bars (mergeCasts, same
  source+action within 500 ms) in up to 6 lanes plus a text list. Verified with private/bars-expect.py and bars-check.mjs: 0 mismatches all paths.

- Range stats: drag on the timeline or type start/end seconds; rangeStats recomputes team and per-player damage, DPS and share from the 1 s series
  (whole buckets; the last one capped at the window end). The whole window equals the summary.

- Names: playerNames (names.ts) yields a row per 03 name change on a player id; summarizeLog yields name items; Report.names maps player number to the
  latest name. The page shows numbers by default; the 顯示角色名稱 checkbox swaps in names (not stored). Verified with private/names-expect.py: 0 mismatches.

- Offline: vite-plugin-pwa (generateSW, prompt via virtual:pwa-register, no manifest) precaches all 5 built files; a waiting version shows a reload bar. Verified in the remote Chrome (test origin
  treated as secure): offline reload serves the page and the never-loaded report worker from the cache and reads two logs. Service workers need HTTPS in production.

- Revives: playerRevives (revives.ts): a 26 Transcendent (1A2) on a player is a revive; raiser = last 26 Raise (94) on it since its last death or revive.
  Window rule as casts. summarizeLog yields revives items; report windows carry revives; the timeline draws green diamonds and each death says who raised it.
  Verified with private/revives-expect.py and revives-check.mjs: 0 mismatches all paths, 64 KiB and 4097 B (19/33/26 revives, 14/33/23 raised).
- Buff bands: UptimeWindow.bands = per party-buff group, the union over all players of its clipped spans; report buffBands per merged column (offsets);
  the timeline draws one purple row per buff. status-uptime-expect.py B rows: 0 mismatches general and fast, 64 KiB and 4097 B (14/24/18 bands).
- Partial results: buildReport(chunks, players, onWindow) offers a snapshot after each summarized window (copy of the player map, final report
  unchanged, tested); the worker posts partial reports (first at once, then at most 1/s); stopping keeps a file's shown windows as 已停止.
- Personal track: choosing a player on the timeline draws one row of cast ticks per skill (SkillRow.times), most casts first, up to 14 rows.
- Action data (user decision: XIVAPI, since cactbot has no recast data): scripts/gen-action-data.mjs turns a saved XIVAPI v2 Action sheet into
  action-data.ts (1713 player actions: GCD = cooldown group 58, else ability; recast, charges); actionInfo/actionKind (actions.ts). SkillRow gets
  kind/recastMs/charges (pets: other); the skill table shows type and base recast; the personal track adds an all-GCD row and groups GCD, ability, other.
  Verified with private/actions-expect.py and actions-check.mjs: 0 mismatches over all ids (7.3 dump: 46501) and per-kind cast totals on the three logs.
  Gaps: global data vs TC 7.3; speed and buffs do not change recastMs.
- Level-cap cooldowns (user decision: xivanalysis, MIT, third-party/xivanalysis/LICENSE): scripts/gen-cooldown-data.mjs writes cooldown-data.ts from xivanalysis
  ACTIONS with patch layers up to 7.3 via xa-data.mjs (cooldown, charges, gcdRecast, cooldownGroup as the job's number; 533 job and role
  actions, BLU/BST/duty/items/LB left out). actionInfo adds gcdMs, group, levelCap; kind stays XIVAPI's.
- GCD idle: gcdIdle(skills, deathOffsets) (report.ts) sums, over consecutive own GCDs, the gap past the earlier one's lock (min(recast, 2.5 s)),
  skipping pairs around the player's death; lists gaps >= 2 s, flags >= 10 s as possibly a phase or mechanic. The player detail shows total, share,
  missed GCDs and the longest 5 gaps; the all-GCD track row marks gaps in red. Verified with private/gcd-idle-expect.py and gcd-idle-check.mjs:
  0 mismatches at 64 KiB and 4097 B (200/96/72 rows). The lock is gcdMs. Gaps: base 2.5 s ignores speed (lower bound); phases are not excluded.
- Cooldown delay: cooldownUses(skills, durationMs, deadSpans(window, player)) models charges per own action or shared group with recast >= 20 s
  (full at start, 500 ms tolerance); held time at full charges outside dead spans, possible uses, early uses (reductions or stale data, shown as uncertain).
  Player detail lists the 8 longest; the track shades held stretches. Verified with private/xa_actions.py, cooldown-expect.py and cooldown-check.mjs:
  0 mismatches at 64 KiB and 4097 B (584/987/757 rows).
- Downtime: decodeActEvents types 34 as targetable; targetability (targetable.ts) lists toggles on 40 targets per window (decoder path in summarizeLog);
  BossProgress.enemies lists hit enemies; downtimeSpans gives spans when no hit enemy is targetable (WindowReport.downtime). GCD idle and cooldown
  delay leave them out; the timeline shows a row. Verified with private/downtime-expect.py and downtime-check.mjs: 0 mismatches (6/12/9 spans).
- Cooldown data fixes: actions.ts XIVAPI_WINS (Thin Air, Subtractive Palette: logs disproved xivanalysis; Ley Lines, Lightspeed and Draw
  were dropped once the layers gave the same values; Lightspeed is now 60 s from the 7.01 layer) and
  recastReductions (game tooltips: Blazing Shot, Heat Blast, Infuriate reducers, Unmend); cooldownUses applies own reducing casts.
  Early uses 1314 -> 3. cooldown-expect.py has its own copy: 0 mismatches at 64 KiB and 4097 B; inputs saved in private/xiv.
  Boss invulnerability: no enemy invulnerability statuses in the logs, and xivanalysis's downtime also uses untargetable spans only.
- Advice: playerAdvice (report.ts) gives per player at most the longest death, the longest GCD gap under 10 s and the longest damage-cooldown hold of
  at least 10 s, in that order (certainty, not length); the player detail lists them first, and a button focuses the timeline (player + range +-5 s).
- Defensives: scripts/gen-defensive-data.mjs (xivanalysis Defensives modules + role actions) wrote defensive-data.ts; defensiveUses gives uses,
  possible uses and times per tracked action; the player detail shows a table. private/defensive-expect.py: 0 mismatches at 64 KiB and 4097 B.
- Personal statuses: UptimeRow.spans (status-uptime-expect.py S rows: 0 mismatches both paths, 64 KiB and 4097 B); report effects carry offsets;
  personalStatuses draws up to 8 non-party, non-whole-window statuses on the personal track (mitigation = name of a defensive anyone used, green);
  the death recap lists statuses held just before killingBlow. Deaths with mitigation then: 2/34, 41/128, 48/82.
- Personal analysis view: a member opens 個人分析 in place of the member table and main events; one shared DamageTimeline keeps
  window, range and cursor (choose); back returns focus to the member button. Checked in the browser with private/browser.
- Support matrix (docs/support.md, apps/web/src/support.ts): only TC 7.3 with plugin 3.0.3.7 is verified; supportOf uses the manual region and
  version (the log has no game version) and the file table shows 已驗證 or what is missing. Other regions and versions are designed, not sampled.
- Main events and phases: windowPhases splits at downtime; windowEvents lists phase starts, downtime, deaths (likely killing blow) and revives;
  the team overview lists them above the timeline with jump buttons; the plot labels P1, P2.
- Icons (user delegated the license call): not bundled. icons.ts links XIVAPI's asset endpoint at ICON_VERSION (WebP, crossorigin, no referrer);
  the service worker caches viewed icons (xivapi-icons), text stays when missing. Reason and the Square Enix policy reading: third-party/xivapi/README.md.
- Narrow and keyboard: at 320 px no page-level side scroll; file table stacks as cards under a 480 px container; member column and
  personal view outside the table. Tab order and focus rings checked in the remote Chrome with a synthetic log.
- Shared cursor: one line across chart and tracks (pointer, arrows, [ and ] set range ends); cursorInfo gives DPS, HP, enemy casts, buffs, last cast.
- Weaving: badWeaves follows xivanalysis Weaving.tsx (allowed by leading cast time 2/1/0, -1 under 1.8 s recast; flagged when late); SkillRow.castMs.
  Delays >= 10 s are long (likely mechanics). gcd-idle-expect.py checks it: 0 mismatches at 64 KiB and 4097 B (808 flagged, 72 long).
- GCD length: SkillRow.starts gives each own cast's GCD start (its own 20 cast bar within castMs + 1 s, else the cast); estimateGcdMs follows
  xivanalysis (scaled intervals, 45 ms batches, mode +-2 weighted, 10 ms, [1.5, 2.5] s, >= 10 intervals); gcdIdle scales locks by it.
  Verified with private/gcd-idle-expect.py (own bar matching and estimate): 0 mismatches at 64 KiB and 4097 B. Medians: MNK 2.05, NIN 1.95, SAM 2.16 s.

- 1.0 structure review (branch simplify; reviewed by separate Claude and Codex sessions): summarizeLog is the only analysis entry and yields one
  window item per closed window (result plus uptime, healing, series, progress, casts, bars, targetable, revives); deaths, outcomes, names and
  diagnostics still stream. The per-analysis generators (playerCasts, statusUptime, ...) are gone; their names in older notes above mean the
  tracker of the same file. summarizeLog(chunks, groups, true) (decodeOnly) sends every line through the decoder; test-log.ts checks both modes
  agree in every analyzer test, and fast-summary.test.ts freezes the 300 random logs as snapshot digests. Shared helpers: actors.ts (ids, credit),
  windowed.ts (closed range, grace check, per-window lists). Web: report.ts (types, buildReport, grouping), timeline.ts, gcd.ts, cooldowns.ts,
  statuses.ts, personal.ts (personalAnalysis memoized per window object; gauges simulated only when read). Partial snapshots now carry their
  player map, so stopping keeps the numbers the shown report used (was a bug). Report JSON hashes (final, partial, chained files) equal the
  pre-review baseline; private checks run with decodeOnly as the general mode (private/review/run-checks.sh, run-web-checks.sh).
  The worker loop is read-batch.ts (readBatch with an injected read, tested): after a read error the batch and the page go on from the
  player map of the last partial report shown. groupFiles reuses one wrapper per window object, so personalAnalysis stays cached while reading.
  actions-check: 0 mismatches since private/xa_actions.py reads the patch layers and actions-expect.py has its own XIVAPI_WINS copy.

- 1.0 acceptance on https://mneme.0x148.com (remote Chrome, synthetic log passed inline, nothing uploaded): after one visit the service worker
  controls the page; offline, the page reopens, reads two files and opens the second file's unvisited report and a personal view.
- Theme (1.1): theme.ts (readScheme/applyScheme, tested) and theme.css (light-dark() tokens, meta[name=color-scheme] via :has); footer select
  外觀 (system/light/dark, only overrides stored). Checked in the remote Chrome: colors switch, the window and personal view stay, reload keeps it.
- Languages (1.1): vue-i18n; locales/zh-TW.json is the source (bundled), zh-CN/en/ja load on first use and are drafts reviewed by Codex.
  i18n.ts picks from navigator.languages (else zh-TW), stores only a choice (`locale`). Analysis modules return message keys, not text.
  Action names per language: scripts/gen-name-data.mjs writes public/names/<lang>-<hash>.json (TC/CN datamining CSV, XIVAPI en/ja),
  runtime-cached; actionName falls back to the logged name. Report adds actionId to recap entries and enemy casts (hashes equal without them).
  zh-TW page text equals the old build except the language menu, a names note and zh-TW names for unused defensives.
  Codex reviewed the translations in 3 rounds (last: Another round: no); it also corrected zh-TW gauge names and two notes.
- Trends (1.2): fightTrends (trends.ts) joins summarized windows with the same zone id and main target across files and visits
  (2+ pulls); the team overview lists pulls (result, remaining HP bar, team DPS, deaths) and switches on click. Real logs: 583 x3, 1302 x21,
  equal to an independent Python grouping. Synthetic 3-pull feeder: private/browser/gen-pulls.py <out.js>.
- Burst alignment (1.2, user chose xivanalysis): scripts/gen-burst-data.mjs (xivanalysis BuffWindow modules + Medicated, same-name action
  ids) writes burst-data.ts; burstCheck (burst.ts) per party buff window (union of the player's party buffs, own group excluded; dead or
  last-10 s windows skipped) lists uses and missed windows; potions per use. Skipped below level 100. Personal view section 爆發對齊.
- nDPS/rDPS step 1 (percentage damage buffs, values from game action tooltips since xivanalysis has none): buffShareTracker
  (source-act damage-buffs.ts) splits each summary damage row by ln(1+b) among its buffs' sources; report rows carry external/given,
  windows givenOutside; the members table shows nDPS and rDPS. private/buffshare-expect.py + buffshare-check.mjs: 0 mismatches.
- Crit/DH buffs (step 2, user-approved): Battle Litany +10% crit, Battle Voice +20% DH; own rates per window and player = (outcomes -
  buff rate added) / random hits (crit floor 5%), in BuffShareWindow.rates; a crit hit gives the crit buffs ln(g), g = m / (1 + p/(p+X)(m-1)),
  m = 1.35 + p (DH: 1.25). Guaranteed hits (user chose tooltips: 15 actions and gate statuses from 7.38 ActionTransient/Status, saved in
  private/xiv/transient-7.38.json) are left out of the rate and give ln(1 + X(m-1)). buffshare-expect.py (parses the tooltips itself): 0 mismatches.
- Enemy debuffs and aDPS (step 3): Dokumori F09/10CF and Chain Stratagem 4C5 tracked per enemy and applied to hits on it
  (the byte 26/30 reader now lets these ids through on non-player targets); single-target buffs (cards F2F/F31 at 6% or 3% by the
  target's 03 job, Standard Finish 71D/839, Devilment 721) are also summed in BuffShareRow.single; aDPS = (damage - single) / duration,
  shown before nDPS. buffshare-expect.py (own 03 jobs, single column): 0 mismatches. Real logs: only 1207 has cards and Chain Stratagem.
- Raidwide mitigation (1.2, user choice): scripts/gen-mitigation-data.mjs classifies the 7.38 Status sheet by description into
  mitigation-data.ts (t taken reduced, s barrier, d enemy damage dealt reduced); raidwideTracker (raidwides.ts) groups enemy 21/22 hits on
  players by source+action+sequence (3+ targets) with each target's damage, HP before and active statuses, plus d statuses on the enemy;
  web raidwides.ts keeps hits on >= 75% of members and tags those with nothing covering half. Team overview section 全團傷害.
  private/raidwides-expect.py + raidwides-check.mjs: 0 mismatches. Synthetic feeder: private/browser/gen-raidwide.py.
- Interface 1.3 (deployed as v1.3.0): views files / session / pull with a top bar (fight, pull, member selects; name switch
  on by default, stored only when off; language; palettes light, dark, retro, parch via data-theme). Pull page: pull rail, boss HP ring, findings
  (team.ts teamFindings), tabs members / raidwides / events, sortable member table with one i tip each for aDPS, nDPS, rDPS and DPS by pull last.
  Personal view: header tiles and rings, advice cards, rotation, burst, gauge, cooldown and damage-source panels. Death recap in SideSheet (dialog
  closedby=any) with hpSteps chart. Components: InfoTip (popover), ProgressRing, ScrollRegion, SideSheet, JobIcon. Analysis code untouched since 1.2,
  so report hashes are unchanged. Translations reviewed by Codex in 2 rounds (last: Another round: no). Checked in the remote Chrome with synthetic
  feeders at 1440 and 320 px (no side scroll), four palettes, keyboard tabs, sorting, popovers, Escape and focus return on the sheet.
  Before (deployed v1.2.0) and after screenshots: private/ui-1.3. Death feeder with a lethal hit: the raidwide feeder plus one 21 and one 25 line.
- 1.3 design system (after the user's preview feedback): shared atoms in ui.css and components in src/ui (BrandMark, ContentCard, SectionTitle, KeyCard,
  StatValue, ShareMeter, ProgressRing, TabStrip, InfoTip, ScrollRegion, SideSheet, JobIcon, GameIcon); the pull page is split into src/pull parts
  sharing context by provide/inject. Home has a centered gold brand, file table with region/version selects, verify tip and per-row open, features,
  support table and methods. Stable member numbers 1-n per fight (members.ts); burst table (burstRows); timeline card with hover box. Fixed: ProgressRing
  mask measured 50% of the corner distance (rings too thick); hidden labels in ScrollRegion widened the page at 320 px. Checked in the remote Chrome
  with gen-pulls.py and gen-raidwide.py feeders: 1440 and 320 px (no side scroll), dark and retro palettes, hover box, sheet, tabs, personal view.

## Next task

1.0 to 1.3 are deployed (v1.0.0 to v1.3.0 tagged and pushed). 1.4 is in progress on branch rotation-1.4 (not pushed).
1.4 so far: buff window engine (rotation/windows.ts) and rules (rotation/jobs.ts) for every job except SCH and BLM (no
xivanalysis window to port); the 職業檢查 panel labels rules outside VERIFIED as not verified on real logs.
private/review/run-rotation.sh (rotation-expect.py + rotation-check.mjs): 0 mismatches on the three logs at 64 KiB and 4097 B,
including the single DRK, MNK and PCT pulls. Rules, skipped evaluators and decisions: docs/architecture.md 職業檢查（1.4）.
Combos (rotation/combos.ts, private/combos-expect.py + combos-check.mjs): 0 mismatches on the three logs at 64 KiB and 4097 B.
Procs (rotation/procs.ts from xivanalysis Procs modules; private/review/run-procs.sh): 0 mismatches on the three logs at 64 KiB and 4097 B.
Every xivanalysis generator reads data with patch layers up to 7.3 (scripts/xa-data.mjs); burst-data only changed Manafication to 30 s; private/xa_actions.py parses root and layers on its own
(533 actions, equal to cooldown-data.ts). Runners use private/xiv/xa-src and private/xiv/xa-def (Defensives modules copied from xa-src).
DoTs (rotation/dots.ts from xivanalysis DoTs modules; private/review/run-dots.sh): 0 mismatches on the three logs at 64 KiB and 4097 B.
SCH/BLM synthetic pull (private/browser/gen-sch-blm.py <out.js> [out.log], level 100, 120 s, BLM MP in field 34): DoT, proc,
Polyglot overcap, cooldown holds and the short fire phase (BLM cycles) show. xivanalysis has no SCH window module.
BLM cycles (rotation/blm.ts from xivanalysis RotationWatchdog + Gauge + evaluators; level 100): decodeActEvents reads caster MP
(21/22 field 34, before the cast's cost) into ActionEffect.sourceMp, PlayerCast.mp and SkillRow.mp. The precast Fire III is logged
before the in-game 260, so a window opening on Fire IV/Despair/Flare Star starts in Astral Fire III. private/review/run-blm.sh
(blm-expect.py + blm-check.mjs): 0 mismatches at 64 KiB and 4097 B (1211: 9 pulls, 118 cycles; 1207 synced, 1210 no BLM).
BLM Triplecast (blmTriplecast, xivanalysis Triplecast BuffWindow + InstantCastUsageEvaluator): same runner, T/O rows, 47 windows, 0 mismatches.
ACT stamps Triplecast/Swiftcast/Firestarter 26/30 at the cast's ms after the cast line, so casts go before statuses there.
Level gap: cooldownUses, gcdIdle, defensiveUses and advice use level-cap recasts at every level (1207 is synced 50/60). Source for
per-level values: XIVAPI per patch (version=7.3): Action (base recast, charges, ClassJobLevel) plus Trait (job, level) and
TraitTransient text, e.g. trait 189 Hyper Lightspeed (AST 68) "Reduces Lightspeed recast time to 60 seconds"; base 90 s, 2 charges.
Per-level recasts (done): trait-data.ts from XIVAPI 7.3 Trait/TraitTransient; actionInfo(id, level), recastReductions(id, level);
skill rows, cooldownUses and defensiveUses use the player's 03 level. Only Aurora differs from xivanalysis at 100 (trait gives 2 charges).
Private: xa_actions.py trait_steps/at_level (own parse), cooldown/defensive expectations read levels from 03; 0 mismatches on all logs.
action-data.ts is now XIVAPI 7.3 (994cabd497f33d52), saved in private/xiv/actions-7.3.json and traits-7.3.json.
AST Draw and Divination cards/Lightspeed (rotation/ast.ts): synthetic tests only (no level-100 AST pull in the logs).
MNK forms, Perfect Balance, nadi, bookending (rotation/mnk.ts; private/review/run-mnk.sh): 0 mismatches on the one 07 pull.
DNC dances (rotation/dnc.ts, DirtyDancing): synthetic tests only.
DRK Esteem (rotation/drk.ts; private/review/run-drk.sh): 0 mismatches on the one 07 pull (5 windows).
BRD Iron Jaws per enemy hit (PlayerCast.enemies, SkillRow.enemies): synthetic only.
Full xivanalysis module audit (per job: ported, approximated, skipped with reason, unported, support): docs/architecture.md
"xivanalysis 模組盤點". Home page tagline removed (BrandMark has no tagline prop now).
Synthetic five-job feeder: private/browser/gen-jobs.py <out.js> [out.log] (AST, MNK, DNC, DRK + pet, BRD with mistakes).
Funnel for the user may still be up: preview terminal "funnel-preview" serving a copy of dist from the old session's scratchpad,
tailscale funnel --https=8443; close with `tailscale funnel --https=8443 off` and stop that terminal when the user is done.
Scope widened (user, 2026-12-16): statistics correctness, a shared job-analysis layer (Finding contract) and every xivanalysis module
for all 21 jobs; plan, regression case (1211 pull at line 354836, 649.5 s) and work order in docs/architecture.md "1.4 範圍與分析架構".
The user picked these ports: missing Tinctures (DRG/PCT/SAM/SCH, plus BLM/DNC/RDM/SMN, which the audit missed), DRG/SAM/VPR Buffs
(DRG also counts bad Life Surge consumers), WAR SurgingTempest. Not started: they wait for the Finding contract.
User confirmed the architecture, the active-time denominator (full-length figure shown beside it) and decoding 23/04/261.
Done: decodeActEvents types 04 remove-combatant, 23 cancel, 261 combatant-memory (ModelStatus, BNpcNameID only);
private/review/run-lifecycle.sh: 0 mismatches and 0 invalid-fields on the three logs at 64 KiB and 4097 B. The fast path does not read them yet.
ModelStatus = RenderFlags, not targetability (private/review/modelstatus-research.md); 261 stays out of the fast path (user).
Lifecycle downtime done (targetable.ts: 03/25/04 + 34, pets skipped, proven/likely): run-downtime.sh and every downstream
private check (web, rotation, combos, procs, BLM, MNK, DRK) give 0 mismatches at 64 KiB and 4097 B; 青龍 pull 9: 66.0-93.1, 153.5-186.3 s.
Done since: GCD uptime over active time (GcdIdle.activeMs). Job analysis layer apps/web/src/jobs/: finding.ts (Finding, Goal,
JobInput with active spans), one file per job registered in jobs/index.ts (jobResult), shared uptime.ts (opener grace),
tincture.ts (potions overlapping the pull, observation only), view.ts. All 21 jobs have modules (six parallel agents; reports in
`private/jobs/*-report.md`). RPR Soul +10 on a Death's Design target's death (designSoulGains; WindowReport.enemyDeaths).
Real-log checks: private/review/checks.py runs every private check in parallel with cached expectations (--quick, --worktree,
names or groups report/analysis/jobs); jobs/<job>-expect.py (jobctx.py) vs jobs/job-check.mjs: 331 runs, 0 mismatches.
GNB, AST, NIN, BRD, DNC, VPR, SMN have no level-100 player in the logs (synthetic only). Page: 職業分析 panel (pull/JobFindingsPanel.vue)
first in the personal view; messages under locale key job.<JOB>.<rule> (zh-TW source, zh-CN/en/ja by an agent, drafts).
Footer shows v<apps/web package.json version>+<short commit> (SemVer build metadata; version.ts, vite.config.ts).
Panel tested by the user and pushed (main 26ab107, deployed). 1.4 done criteria (user): the shared rules below, then tag v1.4.0;
jobs without level-100 real logs (GNB, AST, NIN, BRD, DNC, VPR, SMN) are fixed when such a log turns up; data gaps (DRK Darkside
and Dark Arts lines, GNB Sonic Break and NIN Doton ticks, SGE pre-pull Kardia target) are known limits, not blockers.
Shared rules done (apps/web/src/jobs/common/, keys `common.<rule>.*`, checks common:<rule>; audit in docs/architecture.md):
aoe, swiftcast, utilities (with DisengageGcds), interrupts (23 cancels, ReportRow.cancels), positionals (21/22 flags high byte =
bonus percent, PlayerCast/SkillRow bonusPercent), overheal (per direct heal rows). checks.py all: 367 runs, 0 bad; npm run check passes.
1.4 shipped: v1.4.0 tagged and pushed, main deployed.
1.5 mobile in progress on branch mobile-1.5 (worktree .worktrees/mobile, not pushed): bottom action bar (user decision), settings
popover, touch sizes, stacked table cards, timeline pinch/pan, rotation anchor, worker crash recovery; decisions in
docs/architecture.md 手機與平板（1.5）. Checks: npm run check, checks.py report (73 runs, 0 bad), private/browser/cdp-audit.mjs.
Next step: the user tests on a phone (funnel); then merge to main and push on request.
Later versions: motion 1.6.
Deployment: wrangler.jsonc (assets only), apps/web/public/_headers, .github/workflows/deploy.yaml (main deploys, branches upload previews).
Remote browser: AGENT_BROWSER_CDP, run agent-browser outside the sandbox, serve vite preview on the host's eth0 address (check with ip -4 addr
outside the sandbox). Funnel for the user: vite preview on 127.0.0.1:4175 with __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS set to the tailnet host,
then tailscale funnel --bg --https=8443; it publishes apps/web/dist, so put only synthetic logs there. Synthetic feeders: private/browser.

## Working agreement

Add the smallest tested slice. Use mature libraries for general infrastructure.
Keep each layer testable without its neighbors. Do not create empty packages for roadmap features.
Start fixes with a failing test. Preserve old results when recomputing immutable snapshots.
When stopping, replace the checkpoint and next task here with verified facts, gaps and one testable next step.
Keep decisions in the two linked documents. Do not append chat transcripts or duplicate plans.
