// Buffs a player gives others, one row per status id: add a row here when a patch adds a buff, change its values when
// a patch does. The rows with a group are the party-wide buffs on players that get their own columns: every cactbot
// ui/jobs/buff_tracker.ts entry with partyOnly: true, as the status ids of its gainEffect, resolved through
// resources/effect_id.ts, with the entry's name as group and in that file's order.
// Source: https://github.com/OverlayPlugin/cactbot at commit 36b206c78a6615bbedfaa9e0b74be24e0d2a9175.
// License: Apache-2.0, Copyright 2017-2024 https://github.com/OverlayPlugin/cactbot (third-party/cactbot/LICENSE).
// Changes: kept only the partyOnly entries' gainEffect ids and the entry keys. Retrieved: 2026-12-14.
// Debuffs that cactbot tracks on enemies (chain, mug, dokumori) are not player statuses and have no group.
// The values are from the game's action tooltips (XIVAPI v2 ActionTransient at 7.38, version 3309dd1cf84f989d,
// retrieved 2026-12-15); action ids noted.
type PartyBuff = Readonly<{
  id: number;
  group?: string;
  // What it adds to the damage dealt, the critical hit rate and the direct hit rate.
  damage?: number;
  crit?: number;
  direct?: number;
  // A debuff logged on the enemy that raises the damage it takes from everyone.
  onEnemy?: true;
  // One player gives it to one other; aDPS leaves out only these (BuffShareRow.single).
  single?: true;
  // Raises only magic damage.
  magicOnly?: true;
  // A card: damage holds for these jobs' role, others get CARD_OTHER_ROLE.
  card?: "melee" | "ranged";
}>;

const PARTY_BUFFS: readonly PartyBuff[] = [
  { id: 0x312, group: "litany", crit: 0.1 }, // Battle Litany (3557)
  { id: 0x511, group: "embolden", damage: 0.05 }, // Embolden on party members (7520)
  // Embolden on the Red Mage itself (patch 7.4 made it 10%).
  { id: 0x4d7, group: "embolden", damage: 0.05, magicOnly: true },
  // Technical Finish (16004) gives 1/2/3/5% for 1-4 steps; the status line does not say which, so 4 steps is assumed.
  { id: 0x71e, group: "technicalFinish", damage: 0.05 },
  { id: 0x8d, group: "battlevoice", direct: 0.2 }, // Battle Voice (118)
  // Radiant Finale (25785) gives 2/4/6% for 1-3 coda; 3 is assumed for the same reason.
  { id: 0xb94, group: "finale", damage: 0.06 },
  { id: 0xe65, group: "starrymuse", damage: 0.05 }, // Starry Muse (34675)
  { id: 0x4a1, group: "brotherhood", damage: 0.05 }, // Brotherhood (7396)
  { id: 0x756, group: "divination", damage: 0.06 }, // Divination (16552)
  { id: 0xa27, group: "arcaneCircle", damage: 0.03 }, // Arcane Circle (24405)
  { id: 0xa8f, group: "searingLight", damage: 0.05 }, // Searing Light (25801)
  { id: 0xf09, damage: 0.05, onEnemy: true }, // Dokumori (36957)
  { id: 0x10cf, damage: 0.05, onEnemy: true }, // Dokumori
  { id: 0x4c5, crit: 0.1, onEnemy: true }, // Chain Stratagem (7436)
  { id: 0xf2f, damage: 0.06, single: true, card: "melee" }, // The Balance (37023)
  { id: 0xf31, damage: 0.06, single: true, card: "ranged" }, // The Spear (37026)
  // Standard Finish (16003) on the dancer and its partner: 2/5% for 1-2 steps; 2 steps is assumed.
  { id: 0x71d, damage: 0.05, single: true },
  { id: 0x839, damage: 0.05, single: true },
  { id: 0x721, crit: 0.2, direct: 0.2, single: true }, // Devilment (16011), on the dancer and its partner
];
// A card on the other role.
const CARD_OTHER_ROLE = 0.03;
// Tanks and melee DPS, as ClassJob ids with base classes: the Balance's role.
const MELEE_OR_TANK = new Set([
  1, 2, 3, 4, 19, 20, 21, 22, 29, 30, 32, 34, 37, 39, 41,
]);

export const buffTable: ReadonlyMap<number, PartyBuff> = new Map(
  PARTY_BUFFS.map((buff) => [buff.id, buff]),
);
// Status id to the buff's column.
export const partyBuffs: ReadonlyMap<number, string> = new Map(
  PARTY_BUFFS.flatMap(({ id, group }) => (group ? [[id, group]] : [])),
);
export const enemyBuffs: ReadonlySet<number> = new Set(
  PARTY_BUFFS.flatMap((buff) => (buff.onEnemy ? [buff.id] : [])),
);
// A buff's damage increase on a player of this job; a card's full value when the job is unknown.
export const damageIncrease = (buff: PartyBuff, job: number | undefined) =>
  buff.card === undefined ||
  job === undefined ||
  (buff.card === "melee") === MELEE_OR_TANK.has(job)
    ? (buff.damage ?? 0)
    : CARD_OTHER_ROLE;
