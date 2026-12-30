# How Mneme works

This page explains how Mneme turns an ACT network log into the report you see, and why it makes the choices it does. It is written for players who want to know where a number comes from and for people who want to change the code. Exact field positions and function names are left to the code and its tests.

## What stays in your browser and what is sent

Mneme reads your log inside your browser, and the log file itself never leaves it. Reading and every analysis run in the page, so they have to be fast enough on a phone, and they can only use what the log records. Data leaves your browser only when you press a button that says it sends data.

What is kept, and where:

- **The log file** is read from your disk while the page is open. Mneme never copies it into storage and never sends it anywhere.
- **Finished reports** stay in this browser's IndexedDB storage (the `mneme` database) until you delete them or clear this site's data. There is no account, and another browser or device does not see them. See "Saved reports" below.
- **The list under "My shares"** (each share's link, key and delete token) is in this browser's IndexedDB storage too (`mneme-shares`), and nowhere else.
- **Your settings** (language, color theme, names or numbers) are in this browser's local storage.
- **The site itself**, the action name files and the icons you have seen are in the browser's cache, so the page works offline after one visit.
- **Mneme's server** holds only the shares you made: each one encrypted, with its size, when it was stored, when it expires and a hash of its delete token. It cannot read them.

What is sent, and when:

- **Opening the site** downloads the page from Mneme's server. Like any website, the server sees the network address the request comes from.
- **Game icons** come from XIVAPI. The browser asks for the icon's path only, never anything from your log, and sends no `Referer`. This is the only other site the page contacts.
- **Share** uploads one report, a pull or a whole log, after your browser encrypts it. The key exists only in the link, so the server stores data it cannot read. By default the report carries player numbers instead of names, and the date of each pull without the time of day. It expires after 7, 30 or 90 days, and you can delete it sooner. Anyone with the full link can read it. See "Shared reports" below. Uploads are counted per network address for a minute, to slow down abuse.
- **Opening a share link** sends only the share's id. **Deleting a share** sends its id and its delete token.

Nothing else leaves the page. Mneme has no tracking, analytics or ads, and loads no scripts, fonts or styles from other sites. The site also sends the browser a content security policy that allows only Mneme's own server, plus XIVAPI for icons, so the browser itself blocks the page from loading or sending anything to another site. The address bar never holds log data; the one address with more in it is a share link, which you make on purpose. Sending data in any other way would change this promise, and Mneme would get a new major version for it.

## From file to page

```
file → byte slices → lines → events → fights → analyses → report → page
```

1. Reading: A background worker reads the file 4 MiB at a time, so the page stays responsive and memory does not grow with the file size. The first 64 KiB decide whether the file is an ACT network log at all: if more lines parse than fail, Mneme reads the rest; otherwise it skips the file and says so. The same header gives the ACT plugin version and the region setting.
2. Lines: Lines are split on line feeds and decoded as strict UTF-8, so a character or a line break cut across two slices still reads correctly. A line that cannot be read is reported by its position only. Mneme never copies a log line into an error message.
3. Events: Each line type Mneme uses (abilities, statuses, deaths, casts, zone changes, combat state and so on) is checked field by field. A line whose fields do not match the expected layout is kept as unknown and counted, never guessed at.
4. One pass: Every analysis reads the same stream of events in a single pass, and finished fights are sent to the page while reading goes on: the first one right away, then at most once a second. You can open the first pulls while the rest of a large file is still loading. Each update copies every fight read so far to the page. With a 358 MB log and the CPU slowed to phone speed, the last updates took about 0.4 seconds each, so after each update the worker waits ten times as long as that update took to send. If you stop reading, the fights already read stay, and choosing the same file again reads it from the start.
5. Report: The worker sends plain data to the page. The page draws it and recomputes only small things, such as the stats for a time range you select.

There are two ways to read a line: a general decoder that builds full event objects, and a fast path that reads the few fields an analysis needs straight from the bytes. Tests run both on 300 random logs, including broken lines, and require identical results. The fast path falls back to the general decoder whenever a check fails.

## Principles that shape the numbers

- **No guessing.** When the log lacks something, the page says what is missing instead of showing zero. A fight without any player damage is marked "no damage", not "0 DPS".
- **Estimates are labelled.** Overheal, cooldown values for synced levels, and inferred buff windows are shown as estimates.
- **Checked twice.** Every analysis was compared with separately written Python scripts on real logs, at two slice sizes, and both had to agree exactly. The results are in [verification.md](verification.md).
- **No score, no blame.** Mneme lists what happened and when. It does not rank players or claim damage gains it cannot show.

## Fights

### Where a fight starts and ends

A fight is the time the game reports you as in combat. It starts when the game's combat flag turns on and ends when it turns off. A zone change also ends it. A fight still open when the file ends is shown as unfinished, without DPS.

### Clear or wipe

The game writes a victory signal on a clear and a fade-out on a wipe. These signals often arrive slightly after the combat flag turns off, so Mneme waits up to 10 seconds after the end of a fight for one. Without a signal the result is "unknown".

### Grouping

Pulls are grouped by visit: every pull between two zone changes belongs to the same visit. Across visits and files, pulls with the same zone and the same main target count as the same fight, which is how trends and "best wipe" are built. The zone alone is not enough, because one duty can have several bosses. A fight is named after its zone; the main target's name is added only when another fight on the page has the same zone.

### Boss HP and progress

The main target is the enemy with the highest maximum HP that players hit. Its HP after the last hit gives the progress of a wipe, and its HP every second draws the white line on the timeline. The log records HP before each hit, so the remaining HP is slightly too high, by about one hit.

### Downtime

Downtime is when no enemy can be attacked: every enemy that players hit has not appeared yet, has died, has been removed, or has its nameplate hidden. If an enemy nobody attacked was targetable during that time, the period is marked "likely" rather than proven. Downtime is taken out of GCD idle time, cooldown drift and buff window checks, and it splits the fight into phases (P1, P2 and so on).

## Damage and DPS

- Player damage comes from ability lines. Players are the objects whose hexadecimal id starts with `10`. Damage from pets and summons counts for their owner, using the owner field on the same line, which is also how ACT combines pets by default.
- Damage to other players does not count.
- **The fight window has a 500 ms grace period.** The game timestamps the end of combat a little early: in the sample logs, up to 486 ms earlier than hits that belong to the fight. Hits up to 500 ms after the end still count, but the time used for DPS is still from start to end. A hit can only ever belong to one fight, so two pulls 91 ms apart do not share damage.
- Timestamps are cut to whole milliseconds, never rounded, so a hit at .9996 seconds cannot slip into the next second.
- Party members with no damage are still listed, with 0 DPS, because their deaths and statuses still matter.

**aDPS, nDPS and rDPS** answer the question of who caused the damage when party buffs are active.

- Buff values come from the game's own action tooltips (7.3), for example Divination 6%, Embolden 5%, Arcane Circle 3%.
- When a hit lands under several buffs, the extra damage is split between the buff owners in proportion to `ln(1 + bonus)`, so the order buffs were applied does not matter.
- Critical and direct hit rate buffs (Battle Litany, Battle Voice) only take a share of hits that actually crit or direct hit. Each player's own crit rate is estimated from their hits in the same fight. Hits that always crit (such as Inner Release) are excluded from that estimate.
- **nDPS** removes damage that other players' buffs added. **rDPS** removes it too, then adds the damage your buffs gave others. **aDPS** removes only single-target buffs (Astrologian cards, Dance Partner, Devilment), following FF Logs.
- Check: across every fight in the sample logs, the split damage adds back up to the total within rounding error.

## Statuses and party buffs

- A status starts with a gain line and ends with a loss line. If no loss line arrives, it ends when its stated duration runs out. Some statuses in the sample logs never got a loss line, and one got it 184 seconds late.
- Coverage is counted per player and status, merging every source, so two copies of the same buff do not add up to more than 100%.
- The party buff columns use cactbot's list of party buffs. Embolden has two ids (one for the party, one for the Red Mage) and is shown as one column, with an option to split it. Each figure has a small ring in one neutral color, never a good or bad tone: how much of a pull a buff covers depends on how long it lasts, so 18% is not a poor result. A buff that never landed shows a dash and no ring. On a phone the same figures appear as a line of small text under each member's bar.
- **Mitigation** statuses are recognised from the game's own status descriptions ("damage taken is reduced", "nullifying damage", and so on).

## Deaths and recovery

- A death is the game's death line for a player. It arrives 2 to 4 seconds after the killing blow, and on a wipe often after the fight has ended, so deaths up to 5 seconds after the end belong to that fight.
- **The death recap** shows every hit and heal on that player in the 15 seconds before the death line, up to 30 entries, with HP before each hit. It says whether the player had mitigation on at the killing blow. It does not say whether they had a shield: Mneme counts barriers together with damage-reduction statuses and cannot yet tell them apart, so a separate "no shield" would be a guess. On a phone the recap slides up from the bottom of the screen. The killing blow is the last hit at least as large as the HP left. HP is recorded before each hit, so two hits in the same instant can both be marked.
- A **raise** is when the player gets the Transcendent status after getting up. The raiser is the last player who cast Raise on them since they died. A Limit Break raise has no raiser.

## Healing and damage taken

- Damage taken is the damage enemies dealt to a player, plus damage over time on that player.
- Healing counts heals cast by a player or their pet, on anyone, including overheal.
- Heal over time cannot be credited to anyone, because the game writes one total tick for all heals over time on a target. It is shown as one total for the fight.
- **Overheal is an estimate.** Mneme subtracts the HP the target was missing before the heal. Compared with the actual HP after the heal, the estimate is close: effective healing came out at 45–47% of all healing, while the real figure was 42–45%. The gap comes from shields, damage in the same instant, and heals over time.
- Raidwide damage: an enemy attack that hits at least three players is grouped by the game's sequence number, and it is listed when it hits at least 75% of the party. Each one shows which mitigation statuses covered how many players, and "no mitigation" when none covered at least half. For each player hit, the report also keeps the damage they took, the share of their max HP left after it (the HP the line gives before the hit, minus the damage; nothing when the line has no HP), and which damage-reduction and barrier statuses were on them at that moment. A player's raidwide totals, their biggest raidwide hit and how many raidwides they took with mitigation on come from these, so they count raidwides only, not every hit in the pull. A raidwide counts as mitigated for a player when they had a damage-reduction or barrier status, or when the enemy had a damage-down debuff such as Reprisal or Feint. That debuff sits on the enemy, so no one hit carries it, but it lowers every player's hit.
- Wipe attacks: a raidwide is a wipe attack when more than half of the players it hit took at least 5 times their own max HP. Only players whose max HP the log gives are counted, so one player who was immune and took nothing does not change it. No mitigation or healing survives such a hit, so wipe attacks stay out of the "no mitigation" counts, the findings and every player's damage taken. The log's own damage taken total still includes them, and the page takes them off using each player's hit. They still show on the timelines with their own × mark, in the events list and in a death recap, named only "Wipe attack". The log cannot tell whether the fight's timer ran out or a mechanic failed, so the page gives no reason. A single player killed by a hit far above their HP is an ordinary death, not a wipe attack. The 5× line comes from real logs: players hit by the wipe attacks found took 54 to 92 times their max HP, while in every other raidwide most players hit took at most 2.5 times theirs. These logs had wipe attacks in one fight only.

## Abilities and the GCD

### Game data

Whether an action is a GCD or an off-GCD ability, and its base recast, come from the game's action table through XIVAPI (7.3 data). Cooldowns and charges at level 100 come from xivanalysis, which already includes most traits and patch changes. Actions that traits change use the trait values from the game data at every level: Aurora has 2 charges at level 100, and in synced content Lightspeed is 90 seconds before level 68 and 60 seconds after. Two actions use the game data instead of xivanalysis, because the sample logs used them more often than xivanalysis allows: Thin Air (60 seconds, 2 charges) and Subtractive Palette (a 1 second recast, so it is not treated as a long cooldown).

The log does not say which game version it comes from, so Mneme works it out from two things the log does hold. The region is the one most players' home worlds belong to. The version is the one that region had on the day of the fights, from a list of release dates. A wand icon beside the picker marks a version found this way, and the one you choose there always wins. Mneme leaves the choice to you when it is not certain: when no home world is known or no region has a majority, when a fight was on the day a version came out, when the fights span two versions, or when the log is newer than the list of dates can vouch for.

The rules are written for 7.3, and for any other version from 7.0 on the page applies what differs: recasts and charges, gauge rules, buff windows, mitigation and area attack thresholds. The Chinese, Korean and Traditional Chinese versions of a number can hold the skills of a later Global patch, so the region decides which rules a version uses. Setting another version changes the results at once without reading the log again, because the report keeps the values read from the log and the page applies the version when it shows them. A version without its own data uses the 7.3 rules and is marked as not verified. [support.md](support.md) lists the versions and every change.

### One cast, several lines

An area attack writes one line per target. Lines with the same sequence number from the same source are merged into one cast.

### When a GCD starts

For a spell with a cast bar, the GCD starts when the cast bar starts, not when the spell lands.

### GCD length

Each player's actual GCD, including speed buffs, is estimated from the time between their GCDs, the same way xivanalysis does it. With fewer than 10 gaps between GCDs to measure, 2.5 seconds is used.

### GCD idle

This is the time between GCDs beyond the GCD itself:

- Gaps of 2 seconds or more are listed.
- Gaps of 10 seconds or more are marked uncertain, because they are often mechanics the log cannot show.
- Gaps across the player's own death, and downtime, are not counted.
- When downtime falls inside a gap, the time before it and the time after it are listed as separate gaps, and each one needs its own 2 seconds to be listed. So a gap is always drawn where you could have pressed a GCD, never over a transition. Short pieces left out of the list still count toward the idle total.

### Weaving

Weaving follows xivanalysis. Too many off-GCD abilities between two GCDs counts as a problem only when it actually delayed the next GCD.

### Cooldown drift

For every action with a recast of 20 seconds or more, Mneme simulates charges and measures how long the action sat ready but unused.

- Time while the player was dead does not count, and neither does downtime.
- Actions that reduce another action's recast are included (for example, Blazing Shot on Double Check and Checkmate).
- If the log shows an action used before it should be ready, the page marks that action uncertain instead of trusting the data.
- The cooldown table leaves out the defensives, which the defensives table lists instead. A defensive waits for damage, so time spent ready is not a delay. Other support cooldowns, such as Arcane Circle, True North and Battle Voice, stay in the cooldown table.

### Defensives

For each defensive action from xivanalysis's lists, the page shows how many times it was used and the most it could have been used. It does not judge whether that was right. Each use time opens the timeline from 5 seconds before the use to 10 seconds after, so what it covered is in view.

### The job checks list

The person page turns each kind of problem into one card. Every time the problem happened gets its own time button on the card.

- Missed bursts make one card. Its count is per burst status and window: with three burst statuses and two party buff windows, there are six to line up. The card has one time per window, even when more than one status missed it.
- GCD gaps of 2 seconds or more make one card, with one time per gap. Gaps of 10 seconds or more are listed too, but they may be a mechanic.
- A job rule's target and its findings share a name and make one card. The card shows the value against the target. A rule that met its target and found nothing is folded into the "met" line under the cards. So is the potion, which is only recorded, never scored.
- Combo mistakes make one card, with each mistake shown from 10 seconds before it.
- The damage cooldown held ready the longest (at least 10 seconds) makes the last card. It may have been held on purpose for a party buff.

Cards are ordered by how sure and how costly the problem is: missed burst windows first, then GCD gaps, then the job rules (most severe first), combos, and the held cooldown. A card whose rule lacks the data it needs says what is missing and gives no advice. A death has no card; the deaths number at the top opens the death recap.

## Burst alignment

Each party buff window is checked for whether the player used their own burst in it. A burst status counts as used in a window when the two overlap. Every burst status is counted in every window, so "3 / 6" means three of six bursts lined up, not three of six windows. Windows that start in the last 10 seconds of the fight, or while the player was dead, are left out.

Mneme first checked each burst use against party buffs, but 60-second cooldowns (Blood Weapon, Fight or Flight, Lance Charge) fall outside every other party buff by design, which flagged half of them falsely. So the check now asks of each party buff window whether it was used.

Party buff windows can come closer together than a burst action's cooldown, for example two windows 24 seconds apart against a 120-second cooldown. Then only one of them can be met, and the other is left out of the count instead of counted as missed. For each burst status, Mneme goes through the windows in order and keeps the earliest time the action could be pressed again. A window that was met moves that time to its press plus the cooldown. A missed window counts as missed only when a press at the later of its start and that earliest time would still fall inside it, and would leave the cooldown ready for the next press that met a window. Such a press moves the earliest time on by the cooldown. Any other missed window shows "On cooldown · not counted" and is out of the total, so two missed windows that only one press could reach count once. A press that met no window changes nothing, because pressing it later would have been better. Presses come from the cast log. When a window the status met has no logged cast (pressed before the log started, or the status landed late), the status's start stands in, so a window met always stays met. This applies only to actions with a known cooldown and one charge, and to Technical Finish, which uses Technical Step's cooldown. A Technical Finish can be held briefly after its step, so two of them may come slightly closer than that cooldown; counting from the Finish only makes the rule more lenient. Burst opened by the job gauge (such as Enshroud and Reawaken) is counted as before. The rule only assumes presses inside a window, so it can count a window as missed that an early press carried into, never the other way round. Windows met are always met.

Potions are checked on their own, because a 270-second cooldown cannot match every window.

The burst tab answers two questions apart. The first is timing: each party buff window is drawn on the same scale, from 5 seconds before it starts to 30 seconds after, with one lane per burst status for as long as it was up. Beside each lane is the result for that status: on time, late by some seconds, missed (with the time it was used instead, if it was), on cooldown and not counted, or a dash when that window is not checked for that status. A use that starts within 5 seconds of the window opening is on time; a later one is late by the seconds past the window's start. A late use still counts as met, here and in the numbers at the top. A burst status that is itself a party buff, such as Battle Litany, is not checked against windows of that same buff, whoever gave it. With two players of one job, only the buff a player gave themselves counts as their use (see [Job gauges and job checks](#job-gauges-and-job-checks)). The (i) at the end of the tab row explains the tab that is open, so the burst and rotation tabs each keep their explanation in the same place. The second is whether everything due was pressed during the player's own buff windows (such as Raging Strikes), whether or not they met a party buff. A rule where every window was full takes one line; otherwise every window is listed with each action's count against what was expected, so an action left out every time stands out as one column.

## Job gauges and job checks

### Gauges

The log does not record job gauges. Mneme replays each player's casts, statuses and deaths through rules taken from xivanalysis's gauge modules, and shows gains, spending and overcap.

- The replay was checked against the gauge-change markers the game writes on ability lines. On a level 100 log, every gauge gain for WAR, MCH, RDM, RPR, BLM, SGE and WHM matched, except one Reaper cast and 3 of 1,966 Red Mage gains.
- Gauges that depend on random procs or shield breaks (Bard, Dancer, Monk's Chakra, Sage's Addersting) are not rebuilt.

**Job checks** follow xivanalysis rule by rule:

- Buff windows: how many GCDs and key actions landed inside No Mercy, Battle Litany, Starry Muse and similar buffs.
- Combos, procs and damage-over-time uptime.
- Job-specific systems: the Black Mage fire phase and Triplecast, Astrologian cards, Monk forms and Perfect Balance, Dancer steps, Dark Knight Esteem.
- Rules shared by all jobs: area attacks on too few targets, Swiftcast, interrupted casts, positionals, overheal.

Each table on the rotation tab explains only its own rule, next to its title, so a player sees only the rules of their own job. The rules in full:

- Combos: a starter in the middle of a combo, a wrong next step, a combo breaker, a later step with no combo running, a miss, or more than 30 seconds since the last combo GCD, not counting downtime.
- Procs: a proc that ends with fewer uses than its stacks expired, unless it ended at a death, in downtime or at the end of the pull; gaining it again while it is up overwrote it. Only the procs xivanalysis reports are listed.
- Damage over time: for each enemy it was put on, the time from applying it to its removal over the pull length, averaged over those enemies, so adds pull it down. Reapplying before it runs out counts the time left as clipped, in seconds per minute.
- Black Mage fire phase: each switch into Umbral Ice by an ice spell or Transpose starts a cycle. The MP and Paradox on entering Astral Fire set how many Fire IV, Despair and Flare Star the cycle should hold. The last cycle, and one that ends in downtime, are not asked for Fire IV or Flare Star.
- Triplecast: from the status's gain to its removal, including casts in the same millisecond, the GCDs with a cast time it made instant. Fire III on Firestarter and casts under Swiftcast are left out. The window's first Blizzard III is no gain at Astral Fire III, neutral at Astral Fire I and II, and a gain otherwise. Using Triplecast again while it is up overwrites it.
- Astrologian cards: the prepull card counts, and Draw is taken as a 60-second cycle, its 55-second cooldown plus 5 seconds to line up with Divination. Fewer cards than the pull allowed, or holding Draw for a whole cycle, is a missed draw. Drawing again while The Balance, The Spear or Lord of Crowns is unused overwrites it. Each Divination should hold 2 damage cards played inside it and one Lightspeed.
- Monk: wrong GCDs for the form, forms that time out and Form Shift outside downtime. Each Perfect Balance should hold its form GCDs and Form Shift. A nadi gained while already held costs a Phantom Rush. Formless Fist should go to an opo-opo GCD, and Perfect Balance and Fire's Reply should follow one.
- Dancer steps: a dance runs from Standard or Technical Step to its finish, the next step or a death. A finish that hit nothing, a finish short of the full dance (2 steps for Standard, 4 for Technical) when there was time, more steps than the dance has, and a finish with no steps are problems.
- Dark Knight Esteem: each Scorn starts a window that runs to the next one or the end of the pull. At level 100 it should hold Abyssal Drain, Shadowbringer, Edge of Shadow, Bloodspiller and Disesteem once each, and a missing Abyssal Drain, Edge of Shadow or Bloodspiller can be made up by an extra one of the others.
- Cooldowns: cooldown cuts that the game's descriptions state, such as Machinist's Heat Blast and Warrior's Fell Cleave, are included. Other cuts make a skill look used before its cooldown, and such skills are marked uncertain.
- Gauges: a combo step adds gauge only when the combo continues, and a skill that must land adds nothing when it misses. In synced content the page uses the gains, costs and caps of that level, such as 5 Ninki from Armor Crush below level 78.
- Defensives: names come from the game data; when an action is missing there, the page shows the log's name or the English one.

Mneme differs from xivanalysis on purpose in a few places:

- Downtime inside a buff window lowers the expected GCD count.
- A party buff such as Arcane Circle opens a window only for the player who gave it, not for another player of the same job who received it. xivanalysis does the same, but ends the window when the other player's buff replaces it. The game keeps the bonus going then, so Mneme lets the window run until the player's own buff would have run out.
- A window cut short by the player's death or the end of the fight is listed but not scored.
- A Black Mage opener cast that started before the fight began is assumed, because otherwise most openers would be reported as wrong.

Checks need a PvE fight at level 70 or above. In a fight synced to between level 70 and 99, such as an ultimate:

- A check is shown only when the skills learned by that level are enough to judge it. A check that expects a skill from a later level is left out, and the page says so.
- Combos, procs, damage over time, burst alignment, defensives and gauges use the skills of that level. When a later trait turns a skill into another one, the earlier skill is counted: Vengeance below level 92, for example, where Damnation is learned.
- Buff windows, area attack targets, positionals and overheal are judged at level 100 only, because their expected numbers assume the full set of skills.

Below level 70, gauges, burst alignment and job checks are skipped, because more of each job works differently there. A few jobs worked differently in the first 7.x versions, and their checks are left out there. [support.md](support.md) lists them. The page says why each time.

A fight is a PvP match when any player in it uses an action that the game data marks as PvP-only. Those actions cannot be used outside PvP, and no PvE fight in the sample logs has one. In a PvP match, gauges, burst alignment, defensives and job checks are skipped, and the page says why: PvP jobs have their own actions, gauges and buffs, which these rules do not describe. Damage, deaths and healing are shown as usual.

For a job goal or finding, Mneme removes the unverified label at level 100 once an independent script matches that check on real level 100 PvE logs at both slice sizes and catches a deliberate error. An estimate keeps its estimate label. Synced checks keep the unverified label because the sample logs cover only some jobs and levels.

A buff window check counts as verified when real level 100 PvE fights in the sample logs give it at least 3 scored windows (not cut short by death or the end of the fight), when a separate script agrees with Mneme on every window, also with the file read in pieces of two different sizes, and when that script catches a deliberate mistake in its expected results for that check. One player is enough, because the comparison checks Mneme against the rule, not the player. Buff window checks that fall short keep the unverified label. See [support.md](support.md) for the verified game version and region.

## Names, icons and languages

- Players are shown by character name by default. A switch replaces names with stable numbers (tank, healer, then damage dealers, the same number for the same person in every pull of a fight), and the page remembers only that you turned names off. With names off, a chocobo companion's name is hidden too and shows as "Player's companion", because its owner typed it; pets keep the game's names (see "Names that players typed" below).
- Action names come from the game data files for each language. Status and enemy names are shown as the log wrote them.
- A mitigation status shows the icon of the skill that gives it: the skill with the same name, a player's skill before a pet's, or else the skill xivanalysis lists as applying it (Galvanize shows Adloquium). A few statuses xivanalysis does not list are matched by hand, such as Arms Up to Passage of Arms. Tank limit breaks have no skill icon and show the name's first character instead.
- Icons are linked from XIVAPI, not bundled, because Square Enix's materials policy does not clearly allow redistributing images taken from the game client, while XIVAPI encourages linking. The browser asks XIVAPI for the icon path only; no log content is sent. Icons you have seen are cached for offline use. Without them, the text still shows. Details: [game-data.md](game-data.md).
- The interface is in Traditional Chinese, Simplified Chinese, English and Japanese. Traditional Chinese is the source text. Changing the language or theme only changes the text; the report is not recomputed.

## Offline and updates

The site is a set of static files. A service worker caches the whole app on the first visit, so the page, the reading worker and all analyses work without a network. When a new version is ready, the page shows a prompt and waits for you to reload, so a file you are reading is never cut off by an update.

## The sample report

"Sample log" on the home page opens a report of a made-up log, so you can look around before you have a log of your own. The log is part of the site (Mneme's tests use the same one), and the page reads it with the same code as a log you choose, so the sample always shows what the current version of Mneme makes of it. It needs no network, and it is not saved in this browser. Its players, zones and boss are invented.

## Saved reports

When a file has been read to the end, the page keeps its report in this browser's IndexedDB storage, so you can open it again later without the log. Saving uploads nothing: the saved report stays in this browser on this device, and another browser or device does not see it. It leaves the browser only if you share it.

- **What is kept.** The finished report (several MB for a night of raiding), the file's name, size and modified time, the region and game version you set, the ones detected from the log, when it was read, and the versions of Mneme and of the analysis that made it, and a fingerprint (SHA-256) of the log's first 64 KiB. From the log's header it keeps the ACT plugin version, the language and region settings, and how many lines parsed or failed, because the verified mark needs them and they are not part of the report. The report is stored as the browser's own copy of the data, not as JSON, so values the log lacked stay missing instead of turning into zeros or blanks. The log itself is never kept. A report reading stopped part way through, or that failed, is not kept: it would look like a whole report in the list, and reading the file again replaces it anyway.
- **Same file, same report.** A file is known by its name, size and modified time. Reading the same file again replaces its saved report. ACT keeps writing to the same log all day, so a later read of a log that grew replaces the earlier one too: same name, at least as large, and the same first bytes (up to 64 KiB) as the saved one. A different log that only shares the name is kept beside it. Opening a saved report gives exactly the report that reading the log gave. Choosing a file whose report is already listed and current reads nothing; a note above the list names it as its row does and lights that row up briefly. Choosing it when its report came from an older analysis, or was stored in a form this page does not know, always reads it again, whether or not the report was opened this visit, and keeps the region and game version you set. Until the new read finishes, the saved report stays in the list on the same row; if reading fails or you stop it, that row still opens the saved report.
- **When it is stale.** Each report records the analysis version that computed it. When Mneme's analysis changes, older reports stay in the list, marked with the version that made them. They still open, but a bar stays at the top of every view of that report, while you scroll or switch pulls, saying which analysis version computed it, that its numbers may differ from the current version, and that putting the same log in again on the home page updates it. On the home page such a report has a small update mark by its game version, and the fights page puts an "Analysis vN" mark beside each fight's name. Both open the same note: the report was computed with older rules and can still be read, putting the same log in again replaces it with one from the current analysis, and a button there chooses the log. Where its pulls sit beside current ones (the fights page, the pull list and each member's DPS by pull), they carry the same version mark. A report made by a newer version than the page you have open (an old tab) cannot be opened: its numbers may come from rules this page does not have. Reload the page to open it. A report whose details another version of Mneme stored in a form this page does not know is marked too and cannot be opened.
- **Player numbers.** Players are numbered across the files you read together, by the character ID the log gives each player. A saved report keeps those IDs instead of numbers, and opening it numbers its players as if its log were read right after the files already open: a player seen before keeps their number and a new one gets the next. So saved reports from different evenings open together with the same numbers as reading their logs together.
- **Deleting.** The bin on a report's row on the home page deletes it (on a phone, Manage above the list shows the bins), and an Undo button stays for 10 seconds, while the page still holds the report in memory. Clear all in Settings deletes every saved report after asking first; the tokens for deleting shares early stay, under My shares, because a share can no longer be deleted before it expires once its token is gone. Clearing this site's data in the browser's settings removes everything.
- **What the list shows.** Each row gives the day of the first fight, the zones of the fights with a boss, how many pulls they had, how many cleared, and the closest wipe, all taken from the report when it was saved. Reports saved before the list showed these give their file name and fight count instead.
- **When the browser will not keep them.** In a private window, with site data blocked, or when the browser's storage for the site is full, the report is not saved and its row on the home page says why. Reading and showing the log work as usual.
- **Several tabs.** All tabs of the site share the saved reports, and a change in one tab shows in the others.
- **No request for persistent storage.** The browser may clear saved reports when the device runs short of space. Mneme does not ask for persistent storage: Firefox would show a permission prompt for it, and a lost report can always be read again from its log.

## Shared reports

A shared report is one pull or a whole file's report, locked in your browser before it leaves the page. The page does the locking with a new random key for each share, and the key goes only into the share link, after the `#`. Browsers do not send that part of a link to any server, so the server stores locked data it cannot read.

- **How to share.** On a pull or on the fights page, press Share. Choose this pull or the whole log it comes from, whether the shared page shows character names (off unless you turn it on, whatever the header's own "Show names" switch says), and how long the link works: 7, 30 or 90 days, 30 unless you choose. Under the names switch, the members of the pull are listed as the shared page will show them. The numbers there are worked out from the very data the share will hold, so they match the shared page even when the page you share from has other logs open and numbers its members differently. Before anything is sent, the dialog says where the share goes and about how big it is: the page locks the report first, on this device, and the size is that of the locked data. Pressing "Send and make a link" uploads exactly that data and shows the link, with buttons to copy it or pass it on, and the day it expires. Only a log read to the end can be shared, because a log still being read, stopped or failed has an incomplete report. When the log on screen is one of those, Share stays available and says why that log is not offered. A saved report can be shared like a log read now.
- **Deleting a share.** The dialog that shows the link can delete it at once. After that, "My shares" on the home page lists every share made in this browser, with its link to copy again and a delete button. Deleting removes the share from the server first and then from the list; a share the server no longer has is removed from the list too. Delete all asks before it starts. An expired share is already gone from the server, so the list only marks it as expired and lets you remove it.
- **"My shares" lives only in this browser.** The list, the link keys and the tokens that allow deleting are kept in this browser's storage and nowhere else. Another browser or device does not see them, and clearing this site's data loses them: the shares then stay readable until they expire, and nobody can delete them sooner.

- **What a share contains.** The report that the page shows for that pull or file: every number, chart and finding comes from it, so the person who opens it sees what you see. A one-pull share also carries the members' numbers from the whole fight, so "Member 8" stays member 8, and the pull's own number, so your pull 3 opens as pull 3. Shares made before the number was kept open as pull 1. It also records which versions of Mneme and of the analysis made it, and the game version you set when that is 7.4 or later, so the viewer sees the same results. The file's name is never included, since it can contain anything you typed. The log itself is never uploaded.
- **Numbers or names.** A share shows players by number unless you turn on character names in the share dialog. With numbers, the share holds no character names at all: they are removed before locking, not hidden. Mneme takes character names only from the log lines that introduce a player, and other places in the report name players by number. With names, the share holds the names of players who appear in the shared pulls, and no bystanders.
- **Names that players typed.** A chocobo companion has the name its owner gave it. When the log introduces a non-player character with an owner, it also gives the row of the game's name table that the name comes from. Pets such as Eos, Carbuncle or an automaton have one. A chocobo companion has none, because a player typed its name. With numbers, Mneme removes the name of every owned character that has no row, and the page shows "Player's companion" instead. Pet names come from the game, so they stay. In the logs Mneme was checked against, every chocobo companion had no row and every pet had one.
- **Dates without times.** With numbers, the share keeps the day each pull started but not the time of day. Every start time moves by the same amount, so that the first pull starts at midnight of the day your clock showed, and the time between pulls stays the same. A page that opens such a share shows each pull's date and no clock time. Since all times move together, a pull that started after midnight can show the day before. With names, the times stay as they were.
- **Character IDs are replaced.** The log gives each character an ID that stays the same from day to day. A share replaces each one with a stand-in that means nothing outside that share, in both modes.
- **What can still point to a player.** The report keeps what its pages show: the day of each pull and the time between pulls, the zone, each member's job, level and numbers, and the names of enemies and pets as the log gives them. Someone who also has another record of the same pull could match it by day and party, as with a screenshot.
- **Anyone with the full link can read it.** The key is part of the link, so anyone you send the link to, and anyone they pass it on to, can open the share. Without the key, nobody can read it, including the server. The browser that opens a link keeps it in its history like any other address, key included, so anyone with access to that browser's history can open the share again until it expires or is deleted. A link that is cut short or changed does not open, and the page says whether the key or the stored data is at fault.
- **Opening a link.** A share link opens straight on the shared pull, or on the fights of a shared log. A line under the top bar says it is someone else's share and read-only, what it holds, whether players show by name or number, and the day it expires; its (i) adds which analysis version computed it and the day it was shared. The report shows in the same pull, member and fights pages the sharer saw, computed again in your browser as for a log of your own, but read-only: nothing on the page can share, save or change it. A share made by an older analysis version carries the same warning as an older saved report. One made by a newer Mneme than the page you have open cannot be opened until you reload the page. A link without its key, a key that is cut short or changed, stored data that is damaged, and a share that was deleted or has expired each get their own message; a deleted share and an expired one look the same, because both are gone. A share whose times within one pull run past 30 days counts as damaged: no pull lasts that long, and the pages would hang stepping through it. So does one that holds far more than any real log gives, such as more than 1,000 pulls, 500 members in a pull, 2 million values in one pull, or a number past a trillion, because the pages would slow down working through it.
- **The key stays in the link.** Opening a share sends only its id to the server. The page keeps the key in memory while it unlocks the report, and never sends, stores or logs it. Every page of the site tells the browser to send no `Referer`, so other sites the page loads from, such as the icon server, do not learn the share's address.
- **It needs HTTPS.** Locking and unlocking use the browser's built-in encryption and compression, which browsers allow only on HTTPS pages and on localhost. On a plain-HTTP copy of the site, sharing says so instead.

## Navigation

Each page of your own reports has its own address, so a reload, Back and Forward, and a bookmark all return to the same place. `/r/<ref>` is the list of one log's fights, `/r/<ref>+<ref>` several logs together, `/r/<ref>/<fight>/<pull>` one pull and `/r/<ref>/<fight>/<pull>/p<member>` one member's analysis.

- **What an address holds.** The ref is a random name of ten letters and digits that the page gives a report when it saves it. It says nothing about the log: not the file name (which can hold anything you typed), not a character name, not the date. The fight is its place in the list of those logs' fights, the pull its number, and the member their number in the fight, the same numbers the page shows with names off. Names and other text from the log never go into an address.
- **It works only in the browser that saved the report.** The report itself stays in this browser, so an address opened in another browser or on another device finds nothing and says so, with the way to get it there: open the same log there, or send a share link. The sample report's address is `/r/sample`, which works anywhere.
- **A report keeps its address.** Reading the same log again, or the same log after it grew, keeps the ref, so a bookmark still opens it. Reports saved before addresses existed get a ref the first time the home page lists them.
- **Files that are not saved have no address.** While a log is still being read, or when the browser could not save its report, its pages can be opened but the address stays at `/`. The address changes to the report's own once the report is saved.
- **The death recap and the scroll position.** Opening a death recap adds a step to Back without changing the address. Going back restores the scroll position and the focused button.
- A share link (`/s/<id>#<key>`) is the one address that leaves your browser on purpose, when you send it. Inside a share, each page has its own address in the same way: `/s/<id>/<fight>/<pull>#<key>` for a pull and `/s/<id>/<fight>/<pull>/p<member>#<key>` for a member, with the numbers the shared page shows. So the copy button at the top passes on the page you are looking at, and a reload or Back stays inside the share. Links made before these addresses existed still open, on the share's first page.

## The pull page

- **Which pull gets named.** The first pull of a fight that cleared is "first clear", even when it is the only pull. Without a clear, the wipe with the least boss HP left is "closest wipe", counting only wipes whose boss HP the log shows and taking the earlier pull on a tie. It is named only when the fight has more than one pull, because one wipe is not close compared with anything. Every other pull gets no label.
- **The three cards.** Team DPS and deaths are ranked among the fight's pulls, highest DPS and fewest deaths first. Deaths after the fight ended do not count. The raidwide card shows how many raidwides had no mitigation out of all of them, for example "2 / 5", wipe attacks left out of both. Pulls are ranked by that share, not by the count, so a longer pull is not marked worse just because it had more raidwides. A pull with no raidwides has no share. It is left out of the ranking, so it does not show up as the best at 0%.
- **The members table and a time range.** With a range selected on the timeline, the DPS scale counts only the damage dealt in that range, the same numbers as the range's own stats. Damage taken and healing always cover the whole pull, and the table says so, because the report keeps them per pull, not per second. The note sits in the row of tabs above the table, so selecting a range never moves the table.
- **Damage taken columns.** Raidwide damage, the biggest raidwide hit and the raidwides taken with mitigation come from the raidwides alone, as described under Healing and damage taken. The total, its bar and these columns leave wipe attacks out, and a line under the table names them. A report saved or shared before the analysis kept each player's raidwide hits has no such data. The table then says the data is missing and that reading the log again fills it in, instead of showing zeros.
- **A raidwide's numbers.** Each raidwide row gives how many players it hit, the average damage per player hit (its total damage over the players hit, rounded), and the lowest share of max HP left. Under 30% that share is red and bold, because the party came close to losing someone. A wipe attack lists its numbers as the log gives them but is never marked, since the party could not have avoided it. With only raidwides chosen in a pull that has none, the list says so; a chosen stretch with none keeps its own note.
- **Times in the events list.** A time button shows the event's own time and opens the timeline around it: a raidwide from 5 seconds before to 5 seconds after, a death from 10 seconds before, a revive or a phase from 5 seconds before, and a stretch when no enemy can be targeted from 5 seconds before to its end. The view never starts before the pull or runs past its end.
- **Mitigation on a raidwide.** In the events list, mitigation that covered at least half the players hit is party mitigation. Each one shows its skill's icon inside a ring with one segment per player hit, filled for each player who had it, so a gap means someone lacked it. The count, such as "7/8", appears only when someone lacked it. A debuff on the enemy, such as Reprisal or Feint, lowers every player's hit, so it counts as everyone. Mitigation that covered fewer than half is personal mitigation, such as Rampart on the tank. It sits at the end of the row in one small group of icons. This is normal, not a warning. Opening a party mitigation lists who lacked it. Opening the personal group lists who had each one. A report saved before the analysis kept each player's raidwide hits shows only names and counts, because it cannot say who. When nothing covered half the players, "no mitigation" still shows, followed by the personal group.
- **Choosing a range without a mouse.** The timeline is a slider. The arrow keys move the cursor 1 second, or 10 seconds with Shift, and Home and End jump to the ends. `[` and `]` set the start and end of the range at the cursor, and Escape clears it. Once a range is set, each edge has its own handle that the arrow keys move.

## The person page

- **The member list.** Opened from the members table, the list keeps that table's order on its current scale (DPS, damage taken or healing). Opened from an address, it lists the members in role order.
- **The DPS split.** Own DPS (nDPS) leaves out what other players' buffs added to your hits. The pale part is that added damage, and the purple part is what your buffs added to other players. DPS is the first two together, and rDPS is the first and the last.
- **The timeline rows.** Each row ends with its number: GCD idle time, burst windows hit, uses against the most uses possible, DoT uptime, how often a proc was gained and wasted, and gauge overcap. By default the page draws only the rows a check looks at: every GCD, burst statuses, cooldowns, the defensives that have a cooldown, raidwides, DoTs, procs and mitigation on the player, and gauges. The other skills and statuses open with the button under the rows. The purple background is when the player had party buffs. The every-GCD row is one solid bar from the first GCD to one GCD after the last, broken where the enemy is away; red marks the idle gaps. Hatching across all rows marks the time the enemy was away.
- **Zooming in.** With a range selected, "This stretch only" shows the range with 15 seconds on each side, so you can see what led into it. Dragging inside the zoomed view picks a new range without moving the view. Jumping from a card or a table moves the view to the new range.
- **The GCD chart.** The rotation tab's small chart counts the gaps between the player's GCDs, from 1.5 to 3.5 seconds in steps of 0.1 seconds. The dark bar is the estimated GCD, so you can see how much the estimate rests on.
- **Estimates.** A number that comes from a model rather than the log (the GCD length, rebuilt gauges, uses possible when a cooldown came back early) carries the 估 mark. When the log does not show something, the row says so instead of showing a number.

## Where the detail lives

- The rules themselves are in the code, with a test for each normal case, each mistake, and each case that should not warn.
- The numbers from the real-log comparisons are in [verification.md](verification.md).
