# What is supported

Mneme opens logs from any region and game version, and says how far that combination was checked:

- **Verified**: the same region, game version and ACT plugin version were checked against real logs.
- **Supported, untested**: the game data for that region and version was compared and the rules follow it, but there is no real log to check the results with yet.
- **Not verified**: neither. The log is analysed with 7.3 data and rules, so results may be off.

The page decides this from `VERIFIED` and `SUPPORTED` in `apps/web/src/support.ts`; this file explains those lists.

## Verified

| Region              | Game version | ACT FFXIV plugin | Sample logs                           |
| ------------------- | ------------ | ---------------- | ------------------------------------- |
| Traditional Chinese | 7.3          | 3.0.3.7          | 13 files, 1.21 GB, 8.77 million lines |

Every analysis matched the independent scripts exactly on these logs. The numbers are in [verification.md](verification.md).

- The log does not record the game version. The page works it out from the players' home worlds and the date, or asks you when it is not certain ([how-it-works.md](how-it-works.md) says when). Without a version, nothing shows as verified.
- The plugin's region setting can differ from the server you played on. One sample log says Global but came from a Traditional Chinese server, so the page goes by the players' home worlds before that setting, and by the region you set before both.

## Supported, untested

| Region              | Game versions                               |
| ------------------- | ------------------------------------------- |
| Global              | 7.0, 7.01, 7.05, 7.1, 7.2, 7.3, 7.4 and 7.5 |
| Chinese             | 7.0, 7.1, 7.2, 7.3, 7.4 and 7.5             |
| Korean              | 7.0, 7.1, 7.2, 7.3, 7.4 and 7.5             |
| Traditional Chinese | 7.0, 7.1 and 7.2                            |

A region that starts late can ship a version number with the job changes of a later Global patch, so the page uses the rules of the version whose skill data matches, not the one with the same number:

| Region              | Its version | Rules used |
| ------------------- | ----------- | ---------- |
| Chinese, Korean     | 7.0         | 7.05       |
| Traditional Chinese | 7.0, 7.1    | 7.2        |
| Traditional Chinese | 7.2         | 7.3        |

Every other version uses the rules of its own number. `RELEASES` in `apps/web/src/patch-data.ts` holds this list.

A version includes the small patches after it: 7.5 covers 7.5 to 7.58. The type, recast, cast time, cooldown groups, charges, job and level of every player action, and every trait's job, level and value, are the same in the Global, Chinese and Korean game data at 7.3, 7.4, 7.45, 7.5 and 7.58. Status effects and tooltips were compared between versions of the Global data only.

A log from the verified region and game version, but read by another ACT plugin version, is also supported and untested: the game data holds, but that plugin's lines were not checked.

These rules change with the version you set. Everything else in the jobs' game data that the page uses stayed the same.

| Since | Job         | Change                                                                                                                                                                                      |
| ----- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.01  | Monk        | Job gauges and job checks start here: Monk worked differently before                                                                                                                        |
| 7.01  | Astrologian | Lightspeed has 2 charges and a 60-second recast. Astral Draw and Umbral Draw recast in 55 seconds, not 60                                                                                   |
| 7.05  | Samurai     | Job gauges and job checks start here: Tsubame-gaeshi worked differently before                                                                                                              |
| 7.05  | Viper       | Job gauges and job checks start here: its combos worked differently before                                                                                                                  |
| 7.1   | Black Mage  | Ley Lines has 2 charges                                                                                                                                                                     |
| 7.1   | Black Mage  | Flare is right from 2 targets, not 3                                                                                                                                                        |
| 7.1   | Dragoon     | Geirskogul gives 1 Nastrond, not 3                                                                                                                                                          |
| 7.1   | Samurai     | Hissatsu: Gyoten recasts in 5 seconds, not 10                                                                                                                                               |
| 7.1   | Gunbreaker  | Double Down costs 1 cartridge, not 2                                                                                                                                                        |
| 7.1   | Dark Knight | Dark Missionary is learned at level 66, not 76                                                                                                                                              |
| 7.2   | Black Mage  | Its job checks start here: Astral Fire and Umbral Ice ran out after 15 seconds before                                                                                                       |
| 7.2   | Black Mage  | Foul is right from 2 targets, not 3                                                                                                                                                         |
| 7.2   | Astrologian | Gravity II is right from 2 targets, not 3                                                                                                                                                   |
| 7.2   | Summoner    | Painflare is right from 4 targets, not 3                                                                                                                                                    |
| 7.2   | Pictomancer | The Starry Muse check is left out in this version only, because one additive spell can belong in it                                                                                         |
| 7.3   | Reaper      | Enshroud recasts in 5 seconds, not 15                                                                                                                                                       |
| 7.3   | Machinist   | Bioblaster is right from 3 targets, not 2                                                                                                                                                   |
| 7.3   | Summoner    | Tri-disaster is right from 4 targets, not 3                                                                                                                                                 |
| 7.4   | Gunbreaker  | Gnashing Fang has 2 charges and Bloodfest a 60-second recast. Double Down costs 2 cartridges. Bloodfest raises the most you can hold to 6 for 30 seconds. Every No Mercy expects Lion Heart |
| 7.4   | Red Mage    | Manafication no longer raises damage, so it has no window or burst check. Its ranged combo has new actions                                                                                  |
| 7.4   | White Mage  | Lilies and the Blood Lily start full. Plenary Indulgence's Confession counts as mitigation                                                                                                  |
| 7.4   | Astrologian | Collective Unconscious no longer mitigates for its caster through the aura status; the status on the party still does                                                                       |
| 7.5   | Summoner    | Painflare is right from 3 targets, not 4                                                                                                                                                    |

The page marks only the exception. The home list and the fights page put an icon on a log that is not verified and say nothing about a verified one: a check in a dashed ring for a supported one, a warning triangle for one that is not verified. The pull page also puts a green check beside the title of a verified log. Every icon opens what was checked or what is missing.

## Known limits

These apply even to the verified combination:

- **PvP.** In a PvP match, recognised by its PvP-only actions, job gauges, burst alignment, defensives and job checks are skipped, and the page says why.
- **Synced content.** From level 70 to 99, the page checks only what the skills learned by then can answer, and uses the gauges and damage-over-time skills of that level. Buff windows, area attack targets, positionals and overheal are judged at level 100 only. So are the Astrologian draw and Divination, Black Mage cycle, Monk form and Dark Knight Esteem checks. Below level 70, gauges, burst alignment and job checks are skipped. The page says what it leaves out.
- **Gauges that are not rebuilt.** Gauges that depend on random procs or shield breaks (Bard, Dancer, Monk's Chakra, Sage's Addersting) are never rebuilt.
- **Missing data.** The log does not contain enough to check Dark Knight's Darkside and Dark Arts, the damage of each Sonic Break and Doton tick, or who a Sage's Kardia was on before the pull.
- **Estimates.** Overheal uses the HP before the heal. Wipe progress uses the boss HP before the last hit, and in a fight with several bosses or a boss that changes id it could pick one already dead (this has not happened in the samples).
- **Red Mage from 7.4.** Embolden raises the Red Mage's own magic damage by 10% since 7.4, but the split of buffed damage still uses 5%, so a Red Mage's own nDPS and rDPS are slightly off (about 0.1% of a hit under two buffs). What Embolden gives the party is unchanged and right.
- **Not counted.** Shields, MP and statuses that do not deal damage are not counted in damage or healing.
- **Enemies and zones.** Every non-player object whose hexadecimal id starts with `40` is treated as an enemy, except pets, which are recognised by their owner. Zone ids are not mapped to duty names.

## What depends on the version

| Part                                        | Depends on              | Source                                                    | Risk when it changes                                     |
| ------------------------------------------- | ----------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| Detected region and version                 | Home worlds, dates      | World ids and release days in `patch-data.ts`             | A new world or a date past the list: the page asks       |
| Line layout (field count and positions)     | ACT plugin version      | cactbot LogGuide, checked on 3.0.3.7                      | A line with moved fields is skipped, never misread       |
| Player and pet ids (`10` and `40` prefixes) | ACT plugin version      | LogGuide 3.0.2.7, checked on 3.0.3.7                      | Low                                                      |
| Job codes and abbreviations                 | Game version (new jobs) | cactbot, codes 1–43                                       | A new job shows as unknown                               |
| Party buff ids                              | Game version            | cactbot buff tracker                                      | A buff with a new id is missing from the columns         |
| GCD or ability, base recast, charges        | Game version            | XIVAPI, global 7.3 data; later changes in `patch-data.ts` | Changed actions are wrong if a region lags behind global |
| Level 100 cooldowns, charges, shared groups | Game version            | xivanalysis (commit 9ff56fb); later: `patch-data.ts`      | Same as above                                            |
| Weaving and GCD length estimate             | The two rows above      | Rules from xivanalysis                                    | Same as above                                            |
| Clear or wipe, targetability                | ACT plugin version      | LogGuide, checked on real logs                            | Low                                                      |
| Action names                                | Game version            | Game data files for each interface language               | New actions fall back to the name in the log             |
| Status and enemy names                      | Region (language)       | Shown as written in the log                               | Text only                                                |
| Game icons                                  | Game version            | XIVAPI, global data                                       | New actions have no icon; the text still shows           |

## Adding a supported version

1. Compare that version's player actions, traits, statuses and tooltips with the version before it, in the region's own game data.
2. Put changed recasts, charges and types in `SKILL_CHANGES` in `apps/web/src/patch-data.ts`, changed gauge rules in `gauge-data.ts` and changed target counts in `jobs/common/aoe-data.ts`, and other changed rules beside the rule they replace, each with the version it starts from. Test each with a case that gives another result under the older version.
3. Add the version to `PATCHES`, and to `RELEASES` for every region that has it, with the rules its skill data matches. Update the tables above. A saved or shared report keeps the values read from the log; the page applies the version when it shows it, so none of this makes older reports out of date.

4. Add the version's release day in each region to `RELEASED` in `apps/web/src/patch-data.ts`, from that region's own notices, and move `KNOWN_UNTIL` to the first day the next version may be out.

`KNOWN_UNTIL` is why a forgotten date does no harm: from that day on the page asks for the version instead of naming an old one. When a later version's date is announced or changes, update it there too.

## Adding a verified combination

1. Get real logs from that region and version, with at least one clear and one wipe.
2. If that version's game data differs, generate the matching data tables first.
3. Compare every analysis with an independent script, as in [development.md](development.md). Every comparison must show zero mismatches at both slice sizes, and no lines may be rejected for bad fields.
4. Add a row to `VERIFIED`, to the table above, and the numbers to [verification.md](verification.md).
