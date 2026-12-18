# Verification results

A number Mneme shows has to be right, so every analysis is checked in two ways:

1. **Synthetic tests**, run by `npm run check`. Small hand-written logs cover each branch of a rule, including broken lines, files cut at every byte, and snapshots of 300 random logs.
2. **Real-log comparison.** A separate Python script, sharing no code with Mneme, reads the real logs, splits the fights and computes the expected values itself. Mneme's output is compared with it entry by entry, with the file read in 64 KiB slices and again in 4097-byte slices. Both runs must show zero mismatches. Each script must also catch mistakes: changing one expected value must produce exactly one mismatch.

This page records the results; [how-it-works.md](how-it-works.md) explains the rules.

A match proves Mneme follows its rules. It does not prove the numbers equal what the game showed.

## Sample logs

Three logs from the Traditional Chinese server, game version 7.3, ACT plugin 3.0.3.7: 517 MB and 4.83 million lines in total. Below, "a / b / c" means the three files in date order (12-07, 12-10, 12-11). The 12-07 log is mostly synced content at level 50 and 60; the other two are level 100.

## Reading and fights

| Check                                               | Result                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Line number, byte position, type, timestamp, fields | Every line read, 0 mismatches. Peak memory 320 / 245 / 197 MB (reading all at once needs 2.6 GB)     |
| Zone changes and combat state                       | 34 / 12 / 9 zones, 138 / 99 / 73 combat state lines, 0 mismatches, 0 rejected lines                  |
| Fights                                              | 61 / 12 / 9, all ended by combat ending. Zone-change endings and unfinished fights: synthetic only   |
| 50 empty fights in the first log                    | Not a splitting error: those zones have no ability lines at all, and ACT's own combat flag stays off |
| Add, remove and change lines for combatants         | 0 mismatches, 0 rejected lines                                                                       |

## Damage

| Check                          | Result                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| Ability lines                  | 21,305 / 52,457 / 45,823 hits, 0 rejected; 1,178 / 618 / 250 outside any fight                   |
| Player and pet attribution     | 13,103 / 30,294 / 25,710 hits counted (102 / 506 / 547 through an owner) from 32 / 8 / 8 players |
| Fight totals and DPS           | 200 / 96 / 72 player rows                                                                        |
| Jobs and levels                | Every counted player has a job; 192 of 200 rows in the first log are synced                      |
| Damage per second, range stats | Per-second totals add up to the fight totals                                                     |
| aDPS, nDPS, rDPS               | 0 mismatches; only the first log has cards and Chain Stratagem                                   |

## Statuses, deaths and healing

| Check                           | Result                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Status lines                    | 49,660 / 46,731 / 20,295 lines, 0 rejected                                                                                            |
| Status coverage                 | 2,365 / 4,505 / 3,301 rows. Three deliberately broken versions of the code gave 1,002, 11 and 4,516 mismatches                        |
| Deaths                          | 27 / 86 / 46 in a fight, 7 / 42 / 36 within 5 seconds after, 1 / 1 / 0 outside. Grace periods of 4 to 60 seconds give the same result |
| Death recap                     | 199 / 838 / 614 entries                                                                                                               |
| Damage taken, healing, overheal | 185 / 96 / 72 rows. Estimated effective healing 45–47%, measured 42–45%                                                               |
| Raises                          | 19 / 33 / 26 raises, 14 / 33 / 23 with a known raiser                                                                                 |

## Results and timeline

| Check                        | Result                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| Clear or wipe                | 3 clears, 2 wipes, 56 unknown / 12 wipes / 7 wipes, 2 clears                         |
| Wipe progress (boss HP left) | 11 / 12 / 9 fights, 13,058 seconds of HP curve                                       |
| Enemy casts, downtime        | 0 mismatches; downtime 22 / 22 / 18 periods                                          |
| Trends                       | One fight pulled 3 times and one pulled 21 times, same as a separate Python grouping |
| Character names              | 0 mismatches                                                                         |

## Abilities and jobs

| Check                                | Result                                                                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Casts and damage sources             | Each player's cast damage equals the fight totals; 1,498 / 3,229 / 2,023 combo hits                                                                                                         |
| Action data (GCD, ability, recast)   | All 46,501 action ids in 7.3, 0 mismatches. Level 100 cooldowns match xivanalysis, apart from the Thin Air and Subtractive Palette corrections and Aurora, which has 2 charges from a trait |
| GCD idle, weaving, GCD length        | 200 / 96 / 72 rows; 808 delayed weaves, 72 of them over 10 seconds. Median GCD: MNK 2.05, NIN 1.95, SAM 2.16 seconds                                                                        |
| Cooldown drift                       | 584 / 987 / 757 rows                                                                                                                                                                        |
| Defensives, raidwides and mitigation | 0 mismatches                                                                                                                                                                                |
| Job gauges                           | Compared with the game's gauge markers on the last log: every gain for WAR, MCH, RDM, RPR, BLM, SGE, WHM matches except one cast, and 3 of 1,966 Red Mage gains are halved by the model     |
| Job checks, combos, procs, DoTs      | 0 mismatches                                                                                                                                                                                |
| Black Mage rotation and Triplecast   | Last log: 9 fights, 118 rotations, 47 Triplecast windows                                                                                                                                    |
| Monk and Dark Knight                 | One fight each in the first log, 0 mismatches                                                                                                                                               |
| Job modules in `apps/web/src/jobs`   | 331 comparisons, 0 mismatches; 367 with the shared rules, 0 mismatches                                                                                                                      |

GNB, AST, NIN, BRD, DNC, VPR and SMN have no level 100 player in these logs and are covered by synthetic tests only.

## In the browser

- The report JSON for all three logs has the same hash in the browser as in Node. Refactors, several files read together, and partial reports were compared the same way.
- Median reading time in the browser: 0.74, 0.63 and 1.62 seconds for 86, 75 and 356 MB.
- Large files, with synthetic logs of 358 MiB (4.66 million lines, 60 fights): the page heap stayed under 60 MB and the worker heap under 45 MB, also with three such logs and two 80 MiB logs read together. Clearing the files brought the page heap back to within about 1 MB of an empty page. Stopping made the page idle within 0.25 seconds and kept the fights already read.
- Offline: after the first visit, the site reloads without a network, reads two new files, and opens a report and personal page it had never shown.
- At 320 px there is no sideways scrolling. The four themes, keyboard tab order, Escape on side panels and focus return were checked with synthetic logs.

## Adding a new sample

Follow "Adding a verified combination" in [support.md](support.md), then add the results here.
