import type { Versioned } from "../../patch-data";

// xivanalysis job overrides, patch 7.3. Each line: job, the module under <job>/modules, then action:minimum enemy
// targets. Only combo starters are checked where upstream allows finishing an existing AoE combo.
export const AOE_ROWS = `
AST AoEUsages.tsx 25872:2
BLM AoEUsages.ts 7422:2 162:2 7420:2 36987:2 25793:3 25795:3 147:4 25794:3 159:3
BRD MultiHitSkills.ts 106:2 25783:2 16494:2 117:2
DNC AoEUsages.ts 15993:2 15995:2 15996:2
DRK MultiHitSkills.ts 16469:3 7391:3 36931:3 3641:3 3621:3
GNB AoE.ts 16141:2 16163:2
MCH MultiHitSkills.ts 16499:3 16497:4 25786:4
MNK AoE.tsx 25767:4 16473:4 70:4 16474:3
PCT AoEUsages.ts 34656:3 34657:3 34658:3 34659:3 34660:3 34661:3
RPR AoE.ts 24376:4 24381:3 24379:3 24392:3 24384:3 36972:4 24400:3 24397:3
SGE AoEUsages.ts 37032:3
SMN MultiHitSkills.ts 25826:4 16510:2 3578:4 25821:3 16515:3 36995:3 25832:3 25833:3 25834:3
VPR AoEChecker.tsx 34614:3 34615:3 34623:3
WAR AoE.ts 16463:3 3550:3 41:2
`;

// Minimums in other versions (each job's AoEUsages or MultiHitSkills module), by action.
export const AOE_CHANGES: readonly Versioned<number, number>[] = [
  { key: 3578, from: "7.5", value: 3 }, // Painflare
  { key: 3578, before: "7.2", value: 3 },
  { key: 16499, before: "7.3", value: 2 }, // Bioblaster
  { key: 25826, before: "7.3", value: 3 }, // Tri-disaster
  { key: 7422, before: "7.2", value: 3 }, // Foul
  { key: 25872, before: "7.2", value: 3 }, // Gravity II
  { key: 162, before: "7.1", value: 3 }, // Flare
];
