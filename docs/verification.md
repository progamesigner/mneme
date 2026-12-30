# Verification results

A number Mneme shows has to be right, so every analysis is checked in two ways:

1. **Synthetic tests**, run by `npm run check`. Small hand-written logs cover each branch of a rule, including broken lines, files cut at every byte, and snapshots of 300 random logs.
2. **Real-log comparison.** A separate Python script, sharing no code with Mneme, reads the real logs, splits the fights and computes the expected values itself. Mneme's output is compared with it entry by entry, with the file read in 64 KiB slices and again in 4097-byte slices. Both runs must show zero mismatches. Each script must also catch mistakes: changing one expected value must produce exactly one mismatch.

This page records the results; [how-it-works.md](how-it-works.md) explains the rules.

A match proves Mneme follows its rules. It does not prove the numbers equal what the game showed.

## Sample logs

The 13 logs from the Traditional Chinese server total 1.21 GB and 8.77 million lines. All use game version 7.3 and ACT plugin 3.0.3.7. Below, "a / b / c / d / e" means the first five files in date order (12-07, 12-10, 12-11, 12-16, 12-17). The remaining logs have their own sections, f (12-20) and g (12-22) in [Logs f and g](#logs-f-and-g), h (12-23) and i (12-24) in [Logs h and i](#logs-h-and-i), and j through m (12-26 to 12-29) in [Logs j through m](#logs-j-through-m).

- a: mostly synced content at level 50 and 60.
- b and c: level 100.
- d: synced content at level 50 to 70, and a PvP match at level 100.
- e: five level 100 pulls, then synced content at level 50 and 60.
- f: eleven level 100 pulls of an extreme trial, then synced content at level 64. The first level 100 Dancer and Gunbreaker in PvE.
- g: a level 100 alliance raid, then synced content at level 50, 58 and 70. The first level 100 Bard, Ninja and Viper in PvE.
- h: synced content at level 50, 60 and 64, then five short clears of old extreme trials at level 100.
- i: a full day at level 100. Thirteen raid clears with 17 different jobs, one fight in an open zone, then fifteen pulls of old trials, six of them of an unreal trial and about 11 minutes long at most. The first level 100 Summoner in PvE.
- j: synced content at levels 60, 68 and 70, plus level 100 pulls of older trials and raids.
- k: synced content at levels 50 and 60.
- l: 28 pulls at level 100, including 21 clears and 7 wipes.
- m: 20 pulls across two level 100 alliance raids.

## Reading and fights

| Check                                               | Result                                                                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Line number, byte position, type, timestamp, fields | Every line read, 0 mismatches. Peak memory 282 / 167 / 161 / 153 / 165 MB (reading all at once needs 2.6 GB)                                                                         |
| Zone changes and combat state                       | 34 / 12 / 9 / 15 / 19 zones, 138 / 99 / 73 / 250 / 87 combat state lines, 0 mismatches, 0 rejected lines                                                                             |
| Fights                                              | 61 / 12 / 9 / 62 / 15, all ended by combat ending except the last fight of d, which is still open when the file ends and is shown as unfinished. Zone-change endings: synthetic only |
| 50 empty fights in the first log                    | Not a splitting error: those zones have no ability lines at all, and ACT's own combat flag stays off. The other files have no empty fights                                           |
| Add, remove and change lines for combatants         | 0 mismatches, 0 rejected lines                                                                                                                                                       |

## Damage

| Check                          | Result                                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Ability lines                  | 21,305 / 52,457 / 45,823 / 32,899 / 46,676 hits, 0 rejected; 1,178 / 618 / 250 / 2,031 / 939 outside any fight                           |
| Player and pet attribution     | 13,103 / 30,294 / 25,710 / 15,687 / 29,031 hits counted (102 / 506 / 547 / 443 / 537 through an owner) from 32 / 8 / 8 / 53 / 28 players |
| Fight totals and DPS           | 200 / 96 / 72 / 431 / 232 player rows                                                                                                    |
| Jobs and levels                | Every counted player has a job; synced rows: 192 of 200 in a, 387 of 431 in d, 192 of 232 in e                                           |
| Damage per second, range stats | Per-second totals add up to the fight totals                                                                                             |
| aDPS, nDPS, rDPS               | 0 mismatches. Cards appear in a, d and e, Chain Stratagem only in a, Dance Partner and Devilment only in d                               |

## Statuses, deaths and healing

| Check                           | Result                                                                                                                                                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status lines                    | 20,295 / 49,660 / 46,731 / 27,973 / 46,746 lines, 0 rejected                                                                                                                                                                                                                |
| Status coverage                 | 2,365 / 4,505 / 3,301 / 6,443 / 4,254 rows. Three deliberately broken versions of the code gave 1,002, 11 and 4,516 mismatches                                                                                                                                              |
| Deaths                          | 27 / 86 / 46 / 271 / 53 in a fight, 7 / 42 / 36 / 46 / 16 within 5 seconds after, 1 / 1 / 0 / 8 / 0 outside. Grace periods of 4 to 10 seconds give the same result. With 20 seconds or more, eight deaths in d that came 14 to 20 seconds after a wipe would join that pull |
| Death recap                     | 199 / 838 / 614 / 2,663 / 551 entries                                                                                                                                                                                                                                       |
| Damage taken, healing, overheal | 185 / 96 / 72 / 399 / 223 rows. In the first three logs, estimated effective healing 45–47%, measured 42–45%                                                                                                                                                                |
| Raises                          | 19 / 33 / 26 / 10 / 42 raises, 14 / 33 / 23 / 10 / 42 with a known raiser                                                                                                                                                                                                   |

## Results and timeline

| Check                        | Result                                                                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Clear or wipe                | 3 clears, 2 wipes, 56 unknown / 12 wipes / 7 wipes, 2 clears / 2 clears, 37 wipes, 23 unknown / 5 clears, 3 wipes, 7 unknown                   |
| Wipe progress (boss HP left) | 11 / 12 / 9 / 62 / 15 fights, 21,439 seconds of HP curve                                                                                       |
| Enemy casts, downtime        | 0 mismatches; downtime 22 / 22 / 18 / 20 / 21 periods                                                                                          |
| Trends                       | Across the five files, 9 fights were pulled more than once (up to 37 pulls); pulls, first clear and best wipe match a separate Python grouping |
| Character names              | 0 mismatches                                                                                                                                   |

## Abilities and jobs

| Check                                | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Casts and damage sources             | Each player's cast damage equals the fight totals; 1,498 / 3,229 / 2,023 / 1,916 / 3,049 combo hits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Action data (GCD, ability, recast)   | All 46,501 action ids in 7.3, 0 mismatches. Level 100 cooldowns match xivanalysis, apart from the Thin Air and Subtractive Palette corrections and Aurora, which has 2 charges from a trait                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| GCD idle, weaving, GCD length        | 200 / 96 / 72 / 368 / 232 rows; 107 / 370 / 320 / 144 / 299 delayed weaves, 6 / 17 / 11 / 1 / 10 of them delaying the GCD by 10 seconds or more. Median GCD in the first three logs: MNK 2.05, NIN 1.95, SAM 2.16 seconds                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| GCD idle gaps and downtime           | 15 logs, 1,703 players with GCD idle in 329 fights, 52 of them with downtime. Every listed gap is a free part between two GCDs: 7,813 gaps, 324 of them 10 seconds or more, 0 overlapping downtime (491 did before the gaps were split). Totals, uptime and the GCD estimate are unchanged. 288 earlier gaps were split by downtime; 176 of their parts are under 2 seconds and not listed, which removes 25 gaps entirely. A separate Python script built the pairs from the skill rows: 0 mismatches in 64 KiB and 4097-byte slices                                                                                                                                               |
| Cooldown drift                       | 580 / 987 / 757 / 1,333 / 1,111 rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Defensives, raidwides and mitigation | 0 mismatches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Raidwides per player                 | 70 / 328 / 316 / 212 / 216 raidwides hit 851 / 2,541 / 2,466 / 1,542 / 1,849 players, 689 / 2,330 / 2,243 / 1,371 / 1,476 with mitigation on. Damage, HP left, statuses, numbers: 0 mismatches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Wipe attacks                         | 10 of the 1,142 raidwides in a to e (0 / 4 / 4 / 0 / 2), all one enemy action in one fight, so the rule is checked against that fight only. Players hit took 53.8 to 92.0 times their max HP (one took nothing); in every other raidwide the majority took at most 2.45 times. 0 mismatches, also on the ten other logs, which have no raidwides. Apart from the new field, the report JSON of all fifteen logs is unchanged                                                                                                                                                                                                                                                        |
| Burst windows out of cooldown reach  | 15 logs, 2,164 party buff windows checked for 560 player rows. 77 missed windows are out of reach (Dragoon 10, Paladin 38, Pictomancer 1, Red Mage 28), so missed windows fall from 385 to 308; windows met stay 1,779. A separate Python script that rebuilds the windows from the raw spans: 0 mismatches in 64 KiB and 4097-byte slices, and 1 for one deliberate mistake. After Technical Finish took Technical Step's cooldown and Searing Light its summoner action: windows met per job unchanged, and no met window lacked its cast. Dancer (73 rows) and Summoner (7 rows) have no party buff window from another job in these logs, so neither rule changes a number here |
| Job gauges                           | Compared with the game's gauge markers on c and e. On c, every gain for WAR, MCH, RDM, RPR, BLM, SGE, WHM matches except one cast, and 3 of 1,966 Red Mage gains are halved by the model. On e, all 2,703 gains match                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Job checks, combos, procs, DoTs      | 0 mismatches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Black Mage rotation and Triplecast   | c: 9 fights, 118 rotations, 47 Triplecast windows. e: 5 fights, 69 rotations, 35 Triplecast windows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Monk and Dark Knight                 | One fight each in the first log, 0 mismatches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Job modules in `apps/web/src/jobs`   | 36 / 760 / 635 / 165 / 310 rows from the job rules and 49 / 580 / 504 / 143 / 274 from the shared rules, 0 mismatches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Players at level 70 to 99 in d, nearly all of them in its 37 pulls synced to level 70 (Astrologian, Dancer, Dragoon, Paladin, Reaper, Sage, Summoner, Warrior), checked by the same separate scripts with the skills of their level:

| Check                   | Result                                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Combos, procs, DoTs     | 149 / 240 / 227 rows, 0 mismatches                                                                                                                       |
| Job checks              | 971 rows from the eight jobs, 0 mismatches. One changed expected value gave exactly 1 mismatch                                                           |
| Shared checks           | 166 / 17 / 361 rows of interrupted casts, Swiftcast and utility skills, 0 mismatches                                                                     |
| Job gauges, game marker | Every Warrior, Astrologian and Reaper gain has the game's marker. Four Spinning Scythes that hit nothing have none, and the replay adds no Soul for them |
| Burst alignment         | Every burst status the players had is one the page checks at that level                                                                                  |

These pulls cover eight jobs, mostly at one level. [Log j](#logs-j-through-m) adds seven more jobs at level 70. The report JSON is unchanged, because the level and the game version are applied when the page shows a report.

Buff window checks: 31 of 37 meet the standard in [how-it-works.md](how-it-works.md) across all 13 logs, with at least 3 scored windows each, and each caught its deliberate mistake. SGE Tincture has one scored window and is not marked verified. The rest have no scored window in these logs and are covered by synthetic tests only.

PvP: d's PvP match is the only fight in the five files with PvP-only actions, so it is the only one where job checks, gauges, burst alignment and defensives are skipped. The report JSON of all five files is unchanged by this.

## Logs f and g

Every comparison above was repeated on these two files: 0 mismatches and 0 rejected lines.

| Check                     | Result (f / g)                                                               |
| ------------------------- | ---------------------------------------------------------------------------- |
| Lines, fights             | 318,031 / 423,948 lines, 19 / 19 fights                                      |
| Clear or wipe             | 6 clears, 6 wipes, 7 unknown / 4 clears, 15 unknown                          |
| Ability and status lines  | 32,451 / 53,030 hits, 36,595 / 47,424 status lines                           |
| Damage                    | 17,708 / 36,131 hits counted (0 / 385 through an owner) from 10 / 49 players |
| Deaths in a fight, raises | 64 / 47 deaths, 21 / 36 raises                                               |
| Raidwides per player      | 108 / 80 raidwides hit 835 / 1,387 players, 781 / 1,187 with mitigation on   |
| GCD idle                  | 120 / 422 rows, 797 / 1,050 gaps                                             |
| Job buff windows          | 319 / 459 windows                                                            |

Scored windows of the rules these logs verified: Dancer's Technical Finish 24, Gunbreaker's No Mercy 4, Ninja's Kunai's Bane 10, Viper's Reawaken 64 and Serpent's Ire 21, and for Bard the burst 3, Army's Muse 8, Raging Strikes 11, Battle Voice 8 and Radiant Finale 9.

Kunai's Bane puts its debuff on the enemy, so its windows open at the cast. The debuff was removed 16.26 to 16.27 seconds after the cast whenever a single target outlived it, so a window lasts 16.25 seconds.

## Logs h and i

Every comparison above was repeated on these two files, with 0 mismatches. The only rejected line is one in h that ACT wrote without its first characters. Mneme skips it, and the separate script calls the same line broken.

| Check                     | Result (h / i)                                                                |
| ------------------------- | ----------------------------------------------------------------------------- |
| Lines, fights             | 168,915 / 692,324 lines, 14 / 29 fights                                       |
| Clear or wipe             | 7 clears, 7 unknown / 22 clears, 6 wipes, 1 unknown                           |
| Ability and status lines  | 14,127 / 68,518 hits, 10,601 / 71,320 status lines                            |
| Damage                    | 9,291 / 41,271 hits counted (175 / 541 through an owner) from 29 / 52 players |
| Deaths in a fight, raises | 0 / 67 deaths, 0 / 45 raises                                                  |
| Raidwides per player      | 44 / 345 raidwides hit 552 / 2,554 players, 403 / 2,169 with mitigation on    |
| GCD idle                  | 197 / 207 rows, 334 / 1,100 gaps                                              |
| Job buff windows          | 23 / 999 windows                                                              |
| Gauge gains with a marker | 17 / 5,392, all of them on a cast that has the game's marker                  |

- The first fight of h is the only one in the nine logs that a zone change ended. The log gives one player level 100 again in the same millisecond as the zone change, but after it. Mneme rightly shows level 64 for the fight.
- ACT was restarted during that fight, so about two and a half minutes of it are missing from the log. Its DPS is too low, because the fight's length includes that time.
- Dancer and Summoner have party buff windows from other jobs for the first time, 58 and 9. The cooldown rule left out 6 of Dancer's. Of the rest, Summoner met all 9 and Dancer 30 of 52. Nearly all of Dancer's misses are in the unreal trial, where the second Technical Finish came at about 200 seconds and the other party buffs at about 130.
- Three buff window checks reached the standard for the first time: the Tinctures of Viper (14 scored windows) and Machinist (10), and Summoner's Searing Light (8). Each caught its own deliberate mistake.
- Twelve White Mage heals in i were cast with the Blood Lily already full. The game gave them no gauge marker, and the replay adds nothing for them either.
- Eight fights in i have two players of one job who share a party buff: Reapers in five, and Pictomancers, Monks and Dancers in one each. A buff now counts only for the player who gave it. Before, 5 scored buff windows belonged to the other player, and others started too early or ended too late.
- For the same reason, 5 party buff windows in those fights are now missed instead of met, because only the other player's buff was up in them: 2 of a Pictomancer, 2 of Reapers and 1 of a Dancer.
- The separate scripts now read who gave each buff from the log's own lines, and agree on every window. In all nine logs, the player pressed the action for every scored window of a party buff, except one Reaper window in g that was already open when the fight started.

## Logs j through m

The four logs contain 110 fights. Mneme identified 51 clears and 9 wipes. The logs did not establish the outcome of the other 50. All 561 comparisons passed.

At level 100, 49 more job checks matched the independent scripts across 1,707 goals and findings. Both slice sizes gave the same results. Changing one expected value at a time gave exactly one mismatch for each of the 49 checks.

| Job         | Checks | Goals and findings |
| ----------- | -----: | -----------------: |
| Dancer      |      8 |                144 |
| Dark Knight |      1 |                  4 |
| Gunbreaker  |      4 |                 25 |
| Ninja       |      7 |                 18 |
| Reaper      |      1 |                  1 |
| Samurai     |      1 |                106 |
| Summoner    |     11 |                925 |
| Viper       |     16 |                484 |

- In m, one Rabbit Medium during Kassatsu accounts for two findings. It was the first example of either finding in the sample logs.
- All six Gunbreaker cartridge goals showed zero waste. The Dancer, Gunbreaker and Summoner potion counts were also zero. These samples check the zero case only.
- Of 2,003 buff windows, 1,891 scored across 21 rules. No additional rule reached the three-window threshold.
- At level 70, j adds Black Mage, Machinist, Monk, Ninja, Samurai, Scholar and White Mage. Both slice sizes matched on 277 job rows (Black Mage 10, Machinist 118, Samurai 95, Scholar 54) and 315 shared rows. The other three jobs had only shared checks at this level.

## In the browser

- The report JSON for the first three logs has the same hash in the browser as in Node. Refactors, several files read together, and partial reports were compared the same way.
- Median reading time in the browser for the first three logs: 0.74, 0.63 and 1.62 seconds for 86, 75 and 356 MB.
- Large files, with synthetic logs of 358 MiB (4.66 million lines, 60 fights): the page heap stayed under 60 MB and the worker heap under 45 MB, also with three such logs and two 80 MiB logs read together. Clearing the files brought the page heap back to within about 1 MB of an empty page. Stopping made the page idle within 0.25 seconds and kept the fights already read.
- Offline: after the first visit, the site reloads without a network, reads two new files, and opens a report and personal page it had never shown.
- At 320 px there is no sideways scrolling. The four themes, keyboard tab order, Escape on side panels and focus return were checked with synthetic logs.

## Adding a new sample

Follow "Adding a verified combination" in [support.md](support.md), then add the results here.
