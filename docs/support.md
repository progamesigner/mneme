# What is supported

Mneme opens logs from any region and game version, but it only calls a result verified when the same region, game version and ACT plugin version have been checked against real logs. The page decides this from `VERIFIED` in `apps/web/src/support.ts`; this file explains that list.

## Verified

| Region              | Game version | ACT FFXIV plugin | Sample logs                         |
| ------------------- | ------------ | ---------------- | ----------------------------------- |
| Traditional Chinese | 7.3          | 3.0.3.7          | 5 files, 640 MB, 5.54 million lines |

Every analysis matched the independent scripts exactly on these logs. The numbers are in [verification.md](verification.md).

- The log does not record the game version, so you enter it on the page. Without it, nothing shows as verified.
- The plugin's region setting can differ from the server you played on. One sample log says Global but came from a Traditional Chinese server, so the region you set on the page wins.

The Global and Chinese regions, and other Traditional Chinese versions, have no samples yet. Their logs open and are analysed, and the page marks the results unverified.

## Jobs

Job checks need a level 100 player in a real PvE fight to be verified. A player counts once, however many fights or files they appear in. In the sample logs:

| Real level 100 samples | Jobs                                   |
| ---------------------- | -------------------------------------- |
| None                   | GNB, AST, NIN, BRD, DNC, VPR, SMN      |
| One player             | BLM, DRG, DRK, MNK, PCT, RDM, RPR, SCH |
| Two or more players    | PLD, WHM, SGE, SAM, MCH, WAR           |

Jobs without samples are tested on synthetic logs only, and their panels say so. Level 100 players in PvP do not count, because PvP has its own actions, which the job checks were not written for.

## Known limits

These apply even to the verified combination:

- **PvP.** Mneme does not recognise PvP. A level 100 player in a PvP match gets the same job checks as in PvE, although PvP has its own actions.
- **Synced content.** Below level 100, job gauges, burst alignment and job checks are skipped, and the page says why. Gauges that depend on random procs or shield breaks (Bard, Dancer, Monk's Chakra, Sage's Addersting) are never rebuilt.
- **Missing data.** The log does not contain enough to check Dark Knight's Darkside and Dark Arts, the damage of each Sonic Break and Doton tick, or who a Sage's Kardia was on before the pull.
- **Estimates.** Overheal uses the HP before the heal. Wipe progress uses the boss HP before the last hit, and in a fight with several bosses or a boss that changes id it could pick one already dead (this has not happened in the samples).
- **Not counted.** Shields, MP and statuses that do not deal damage are not counted in damage or healing.
- **Enemies and zones.** Every non-player object whose hexadecimal id starts with `40` is treated as an enemy, except pets, which are recognised by their owner. Zone ids are not mapped to duty names.

## What depends on the version

| Part                                        | Depends on              | Source                                      | Risk when it changes                                     |
| ------------------------------------------- | ----------------------- | ------------------------------------------- | -------------------------------------------------------- |
| Line layout (field count and positions)     | ACT plugin version      | cactbot LogGuide, checked on 3.0.3.7        | A line with moved fields is skipped, never misread       |
| Player and pet ids (`10` and `40` prefixes) | ACT plugin version      | LogGuide 3.0.2.7, checked on 3.0.3.7        | Low                                                      |
| Job codes and abbreviations                 | Game version (new jobs) | cactbot, codes 1–43                         | A new job shows as unknown                               |
| Party buff ids                              | Game version            | cactbot buff tracker                        | A buff with a new id is missing from the columns         |
| GCD or ability, base recast, charges        | Game version            | XIVAPI, global 7.3 data                     | Changed actions are wrong if a region lags behind global |
| Level 100 cooldowns, charges, shared groups | Game version            | xivanalysis (commit 9ff56fb)                | Same as above                                            |
| Weaving and GCD length estimate             | The two rows above      | Rules from xivanalysis                      | Same as above                                            |
| Clear or wipe, targetability                | ACT plugin version      | LogGuide, checked on real logs              | Low                                                      |
| Action names                                | Game version            | Game data files for each interface language | New actions fall back to the name in the log             |
| Status and enemy names                      | Region (language)       | Shown as written in the log                 | Text only                                                |
| Game icons                                  | Game version            | XIVAPI, global data                         | New actions have no icon; the text still shows           |

## Adding a verified combination

1. Get real logs from that region and version, with at least one clear and one wipe.
2. If that version's game data differs, generate the matching data tables first.
3. Compare every analysis with an independent script, as in [development.md](development.md). Every comparison must show zero mismatches at both slice sizes, and no lines may be rejected for bad fields.
4. Add a row to `VERIFIED`, to the table above, and the numbers to [verification.md](verification.md).
