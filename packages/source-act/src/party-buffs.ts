// Party-wide buffs on players: every cactbot ui/jobs/buff_tracker.ts entry with partyOnly: true, as the status
// ids of its gainEffect, resolved through resources/effect_id.ts. Hex id to cactbot entry name, in that file's order.
// Source: https://github.com/OverlayPlugin/cactbot at commit 36b206c78a6615bbedfaa9e0b74be24e0d2a9175.
// License: Apache-2.0, Copyright 2017-2024 https://github.com/OverlayPlugin/cactbot (third-party/cactbot/LICENSE).
// Changes: kept only the partyOnly entries' gainEffect ids and the entry keys. Retrieved: 2026-12-14.
// Debuffs that cactbot tracks on enemies (chain, mug, dokumori) are not player statuses and are not listed.
export const partyBuffs: ReadonlyMap<number, string> = new Map([
  [0x312, "litany"],
  [0x511, "embolden"],
  [0x4d7, "embolden"],
  [0x71e, "technicalFinish"],
  [0x8d, "battlevoice"],
  [0xb94, "finale"],
  [0xe65, "starrymuse"],
  [0x4a1, "brotherhood"],
  [0x756, "divination"],
  [0xa27, "arcaneCircle"],
  [0xa8f, "searingLight"],
]);
