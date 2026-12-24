import type { ActionKind } from "@review/source-act";

// What a new game version changes.

// Rule versions: the Global patches that changed player skills. The log does not say which one it is from, so the
// player does, after the file is read: a report holds 7.3 values, and the page applies another version to what it
// shows. A version covers the small patches after it (7.5 is 7.5 to 7.58), which changed no existing job's recast.
export const PATCHES = [
  "7.0",
  "7.01",
  "7.05",
  "7.1",
  "7.2",
  "7.3",
  "7.4",
  "7.5",
] as const;
export type Patch = (typeof PATCHES)[number];

// Each region's own versions and the rule version whose skill data they hold, matched table by table: a region that
// starts late ships a version number with the job changes of a later Global patch.
export const RELEASES: Readonly<
  Record<string, readonly (readonly [version: string, rules: Patch])[]>
> = {
  Global: PATCHES.map((p) => [p, p] as const),
  Chinese: [
    ["7.0", "7.05"],
    ["7.1", "7.1"],
    ["7.2", "7.2"],
    ["7.3", "7.3"],
    ["7.4", "7.4"],
    ["7.5", "7.5"],
  ],
  Korean: [
    ["7.0", "7.05"],
    ["7.1", "7.1"],
    ["7.2", "7.2"],
    ["7.3", "7.3"],
    ["7.4", "7.4"],
    ["7.5", "7.5"],
  ],
  TraditionalChinese: [
    ["7.0", "7.2"],
    ["7.1", "7.2"],
    ["7.2", "7.3"],
    ["7.3", "7.3"],
  ],
};

// Home world ids by region, first to last: XIVAPI's World sheet and the Chinese and Traditional Chinese game data,
// December 2026. Test servers and the broken ids some logs hold are outside them.
export const WORLDS: readonly (readonly [
  from: number,
  to: number,
  region: string,
])[] = [
  [21, 99, "Global"],
  [400, 419, "Global"],
  [1042, 1201, "Chinese"],
  [2075, 2081, "Korean"],
  [4028, 4035, "TraditionalChinese"],
];

// The day each version opened, from each region's own notices. Every maintenance ended within that day in UTC.
export const RELEASED: Readonly<
  Record<string, readonly (readonly [version: string, day: string])[]>
> = {
  Global: [
    ["7.0", "2024-06-28"],
    ["7.01", "2024-07-16"],
    ["7.05", "2024-07-30"],
    ["7.1", "2024-11-12"],
    ["7.2", "2025-03-25"],
    ["7.3", "2025-08-05"],
    ["7.4", "2025-12-16"],
    ["7.5", "2026-04-28"],
  ],
  Chinese: [
    ["7.0", "2024-09-27"],
    ["7.1", "2025-02-18"],
    ["7.2", "2025-06-24"],
    ["7.3", "2025-09-16"],
    ["7.4", "2025-12-16"],
    ["7.5", "2026-04-28"],
  ],
  Korean: [
    ["7.0", "2024-12-03"],
    ["7.1", "2025-03-18"],
    ["7.2", "2025-07-15"],
    ["7.3", "2025-10-28"],
    ["7.4", "2026-02-03"],
    ["7.5", "2026-04-28"],
  ],
  TraditionalChinese: [
    ["7.0", "2025-11-27"],
    ["7.1", "2026-04-21"],
    ["7.2", "2026-07-28"],
    ["7.3", "2026-11-17"],
  ],
};

// The first day a newer version than the last one above may be out; from then on the page asks instead of guessing.
// 8.0 opens on 2027-02-19 (Global early access), and no region gets it earlier. Traditional Chinese 7.4 has no date
// yet: 7.35 comes on 2027-01-05, and its earlier versions followed at least five weeks after such a patch.
export const KNOWN_UNTIL: Readonly<Record<string, string>> = {
  Global: "2027-02-19",
  Chinese: "2027-02-19",
  Korean: "2027-02-19",
  TraditionalChinese: "2027-02-01",
};

// Jobs whose rules here start later than 7.0, after xivanalysis's own supported range: Monk's Fury, Samurai's
// Tsubame-gaeshi and Viper's combo worked differently before.
export const JOB_FROM: Readonly<Record<string, Patch>> = {
  MNK: "7.01",
  SAM: "7.05",
  VPR: "7.05",
};
// Until 7.2 Astral Fire and Umbral Ice ran out after 15 s, so the Black Mage cycle checks do not hold.
export const CYCLES_FROM: Patch = "7.2";

// A value that holds from a version, before one, or both.
export type Versioned<K, V> = Readonly<{
  key: K;
  from?: Patch;
  before?: Patch;
  value: V;
}>;

type Timing = Readonly<{
  kind: ActionKind;
  recastMs: number;
  charges: number;
  gcdMs: number;
}>;
const gcd = (recastMs: number, gcdMs = recastMs, charges = 0): Timing => ({
  kind: "gcd",
  recastMs,
  charges,
  gcdMs,
});
const ability = (recastMs: number): Timing => ({
  kind: "ogcd",
  recastMs,
  charges: 0,
  gcdMs: 0,
});
// Every player skill whose recast, charges or type is not 7.3's in another version, by action id: what differs, or
// what differs at a level. Since 7.4 at any level: XIVAPI Action sheets 7.3 to 7.58, the same in the Chinese and Korean
// clients, and xivanalysis's 7.4 layer (commit 9ff56fb). Before 7.3: Global Action, Trait and tooltip sheets.
export const SKILL_CHANGES: readonly Versioned<
  number,
  Partial<Timing> | ((level: number) => Partial<Timing>)
>[] = [
  { key: 16146, from: "7.4", value: gcd(30000, 2500, 2) }, // Gnashing Fang: 2 charges
  { key: 16164, from: "7.4", value: ability(60000) }, // Bloodfest: was 120 s
  { key: 7521, from: "7.4", value: ability(110000) }, // Manafication: was 120 s below level 78
  // Enchanted Riposte, Zwerchhau and Redoublement at range under Manafication, new in 7.4.
  { key: 45960, from: "7.4", value: gcd(1500) },
  { key: 45961, from: "7.4", value: gcd(1500) },
  { key: 45962, from: "7.4", value: gcd(2200) },
  { key: 24394, before: "7.3", value: { recastMs: 15000 } }, // Enshroud: 5 s since
  { key: 3573, before: "7.1", value: { recastMs: 120000, charges: 0 } }, // Ley Lines: 2 charges since
  { key: 7492, before: "7.1", value: { recastMs: 10000 } }, // Hissatsu: Gyoten: 5 s since
  // Lightspeed: 2 charges and 60 s since (90 s below level 68).
  {
    key: 3606,
    before: "7.01",
    value: (level) => ({ recastMs: level < 68 ? 120000 : 90000, charges: 0 }),
  },
  { key: 37017, before: "7.01", value: { recastMs: 60000 } }, // Astral Draw: 55 s since
  { key: 37018, before: "7.01", value: { recastMs: 60000 } }, // Umbral Draw: 55 s since
];
