import { type Patch, since } from "../patch";
import type { AdjustInput, Group, WindowRule } from "./windows";

// Buff window rules per job abbreviation, transcribed from xivanalysis job modules (MIT,
// third-party/xivanalysis/LICENSE). Ids are xivanalysis ACTIONS and STATUSES ids.

// PLD: Fight or Flight (pld/modules/FightOrFlight.tsx) and Requiescat (pld/modules/Requiescat.tsx).
const PLD_FIGHT_OR_FLIGHT = 76;
const PLD_REQUIESCAT = 1368;
const PLD_DIVINE_MIGHT = 2673;
const CLEMENCY = 3541;
const HOLY_SPIRIT = 7384;
const HOLY_CIRCLE = 16458;
const CONFITEOR = 16459;
const BLADES = [25748, 25749, 25750];
const one = (actions: number) => ({ actions: [actions], per: 1 });
const per = (n: number, ...actions: number[]) => ({ actions, per: n });
// The window opens within this of the pull's start (xivanalysis TINCTURE_OPENER_BUFFER, rpr OPENER_BUFFER).
const opener = (w: AdjustInput, bufferMs: number) => w.fromMs <= bufferMs;
// Tinctures (core/modules/Tincture.ts and each job's Tincture module): Medicated on the player.
const tincture = (
  rule: Omit<WindowRule, "key" | "actionId" | "statuses" | "durationMs">,
): WindowRule => ({
  key: "tincture",
  actionId: 0,
  statuses: [49],
  durationMs: 30000,
  ...rule,
});

const PLD: readonly WindowRule[] = [
  {
    key: "fightOrFlight",
    actionId: 20,
    statuses: [PLD_FIGHT_OR_FLIGHT],
    durationMs: 20000,
    // Clemency is a spell, not a weaponskill the buff boosts.
    ignore: [CLEMENCY],
    gcds: { expected: 8 },
    expect: [
      // Goring Blade, Confiteor and the three Blades.
      one(3538),
      one(CONFITEOR),
      ...BLADES.map(one),
      // Three of Royal Authority, Atonement, Supplication, Sepulchre or Holy Spirit.
      { actions: [3539, 16460, 36918, 36919, HOLY_SPIRIT], per: 3 },
      // Blade of Honor, Expiacion, Circle of Scorn, Intervene.
      one(36922),
      one(25747),
      one(23),
      one(16461),
    ],
  },
  {
    key: "requiescat",
    // Imperator grants Requiescat at level 96 and above.
    actionId: 36921,
    statuses: [PLD_REQUIESCAT],
    durationMs: 30000,
    sameTimestamp: true,
    track: [HOLY_SPIRIT, HOLY_CIRCLE, CONFITEOR, ...BLADES],
    // Holy spells under Divine Might do not spend Requiescat stacks.
    skip: (c, has) =>
      (c.actionId === HOLY_SPIRIT || c.actionId === HOLY_CIRCLE) &&
      has(PLD_DIVINE_MIGHT),
    expect: [one(CONFITEOR), ...BLADES.map(one)],
    // Less than one GCD of the buff outside downtime: the window cannot hold the combo.
    adjust: (w) => (w.uptimeMs < w.gcdMs ? -1 : 0),
  },
];

// DRG: Battle Litany, Lance Charge and Life of the Dragon (drg/modules/BattleLitany.tsx, LanceCharge.tsx,
// BloodOfTheDragon.tsx) expect the same set.
const DRAGONFIRE_DIVE = 96;
const RISE_OF_THE_DRAGON = 36953;
const GEIRSKOGUL = 3555;
const NASTROND = 7400;
const DRG_SET = [
  16478,
  7399,
  DRAGONFIRE_DIVE,
  RISE_OF_THE_DRAGON,
  GEIRSKOGUL,
  NASTROND,
  16480,
  36956,
].map(one);
// Dragonfire Dive (120 s) fits every other 60 s window: not expected when the last window used it and it
// is still on cooldown for the whole window (LanceCharge.tsx DfdTracker).
const dragonfire = (w: AdjustInput, g: Group) => {
  if (
    !g.actions.includes(DRAGONFIRE_DIVE) &&
    !g.actions.includes(RISE_OF_THE_DRAGON)
  )
    return 0;
  if (w.inside.filter((c) => c.actionId === DRAGONFIRE_DIVE).length === 1)
    return 0;
  const last = w.casts
    .filter((c) => c.actionId === DRAGONFIRE_DIVE && c.at < w.fromMs)
    .at(-1);
  const offCooldown = last === undefined || last.at + 120000 - w.fromMs < 20000;
  const usedBefore =
    w.previous?.some((c) => c.actionId === DRAGONFIRE_DIVE) ?? false;
  return offCooldown || !usedBefore ? 0 : -1;
};
const DRG: readonly WindowRule[] = [
  {
    key: "battleLitany",
    actionId: 3557,
    statuses: [786],
    durationMs: 20000,
    gcds: { expected: 8 },
    expect: DRG_SET,
  },
  {
    key: "lanceCharge",
    actionId: 85,
    statuses: [1864],
    durationMs: 20000,
    gcds: { expected: 8 },
    expect: DRG_SET,
    adjust: dragonfire,
  },
  {
    key: "lifeOfTheDragon",
    actionId: GEIRSKOGUL,
    statuses: [],
    fromCasts: [GEIRSKOGUL],
    durationMs: 20000,
    gcds: { expected: 8 },
    expect: DRG_SET,
    adjust: dragonfire,
  },
];

// RPR: Arcane Circle, Enshroud (rpr/modules/ArcaneCircle.tsx, Enshroud.tsx) and Tincture.
const REAPINGS = [24396, 24395, 24397];
const LEMURES = [24399, 24400];
const SACRIFICIUM = 36969;
const COMMUNIO = 24398;
// The opener circle costs half a burst, rounded up (ArcaneCircle.tsx OPENER_FEE).
const CIRCLE_OPENER = new Map([
  [REAPINGS[0], -3],
  [LEMURES[0], -2],
  [SACRIFICIUM, -1],
  [COMMUNIO, -1],
]);
const RPR: readonly WindowRule[] = [
  {
    key: "arcaneCircle",
    actionId: 24405,
    statuses: [2599],
    durationMs: 20000,
    expect: [
      per(7, ...REAPINGS),
      per(4, ...LEMURES),
      per(2, SACRIFICIUM),
      one(24385),
      per(2, COMMUNIO),
    ],
    adjust: (w, g) =>
      opener(w, 15000) ? (CIRCLE_OPENER.get(g.actions[0] ?? 0) ?? 0) : 0,
  },
  {
    key: "enshroud",
    actionId: 24394,
    statuses: [2593],
    durationMs: 30000,
    sameTimestamp: true,
    track: [...REAPINGS, ...LEMURES, SACRIFICIUM, COMMUNIO],
    expect: [
      per(4, ...REAPINGS),
      per(2, ...LEMURES),
      one(SACRIFICIUM),
      one(COMMUNIO),
    ],
  },
  tincture({
    expect: [per(2, COMMUNIO)],
    adjust: (w) => (opener(w, 15000) ? -1 : 0),
  }),
];

// SAM: Meikyo Shisui (sam/modules/Meikyo.tsx): three sen GCDs.
const SAM: readonly WindowRule[] = [
  {
    key: "meikyoShisui",
    actionId: 7499,
    statuses: [1233],
    durationMs: 15000,
    sameTimestamp: true,
    track: [7477, 36963, 7478, 7479, 25780, 7481, 7484, 7482, 7485, 7480],
    gcds: {
      expected: 3,
      stacks: true,
      allowed: [7481, 7482, 7480, 7485, 7484],
    },
  },
];

// SGE: Zoe (sge/modules/Zoe.tsx) spent on a GCD heal, and Tincture.
const SGE: readonly WindowRule[] = [
  {
    key: "zoe",
    actionId: 24300,
    statuses: [2611],
    durationMs: 30000,
    sameTimestamp: true,
    track: [24318, 24284, 24291, 24286, 24292, 37034],
    gcds: { expected: 1, stacks: true },
  },
  tincture({ expect: [per(2, 24313), one(24314), one(37033)] }),
];

// RDM: Manafication (rdm/modules/Manafication.tsx, 7.3 and earlier): six GCDs that spend it.
const RDM: readonly WindowRule[] = [
  {
    key: "manafication",
    actionId: 7521,
    statuses: [1971],
    durationMs: 15000,
    sameTimestamp: true,
    track: [
      7527, 45960, 7528, 45961, 7529, 45962, 7530, 37002, 37003, 16528, 37004,
      25855, 16524, 25856, 16525, 7511, 7510, 16526, 7514, 7523, 7525, 7526,
      16530, 25858, 37006,
    ],
    gcds: {
      expected: 6,
      stacks: true,
      allowed: [
        7527, 45960, 7528, 45961, 7529, 45962, 7530, 37002, 37003, 7526, 7525,
        16530, 25858, 25856, 7511, 25855, 7510, 37006, 37004, 16528, 7514,
        16525, 16524,
      ],
    },
  },
];

// Tincture modules of jobs without other window checks.
const WHM: readonly WindowRule[] = [
  // Dia is expected once more in the opener.
  tincture({
    expect: [one(3571), one(16532), per(3, 37009)],
    adjust: (w, g) => (opener(w, 10000) && g.actions[0] === 16532 ? 1 : 0),
  }),
];
const WAR: readonly WindowRule[] = [
  tincture({
    gcds: { expected: 12 },
    expect: [
      one(25753),
      one(36925),
      one(36924),
      per(3, 7386),
      per(1, 7387, 25752),
      per(2, 16465, 16463),
      per(3, 3549, 3550),
    ],
  }),
];
const MCH: readonly WindowRule[] = [
  tincture({
    // The Automaton Queen's Pile Bunker and Crowned Collider count for the player.
    pets: [16503, 25787],
    expect: [
      one(2878),
      { actions: [2876], per: 1, statusEnds: 851 },
      one(25787),
      one(36982),
      per(10, 36978),
    ],
    // Five Blazing Shots in the opener.
    adjust: (w, g) => (opener(w, 10000) && g.actions[0] === 36978 ? -5 : 0),
  }),
];

// Jobs with few or no real level 100 pulls; VERIFIED below lists the rules that still qualify.

// GNB: No Mercy (gnb/modules/NoMercy.tsx, 7.3). xivanalysis compares the GCD in ms with 2.47, so Gnashing
// Fang is always expected once; Lion Heart is expected when Bloodfest or Lion Heart is in the window.
const GNASHING_FANG = 16146;
const LION_HEART = 36939;
const BLOODFEST = 16164;
const GNB: readonly WindowRule[] = [
  {
    key: "noMercy",
    actionId: 16138,
    statuses: [1831],
    durationMs: 20000,
    gcds: { expected: 9 },
    expect: [
      per(0, GNASHING_FANG),
      ...[16147, 16150, 25760, 16153, 16165, 16159].map(one),
      per(0, LION_HEART),
    ],
    adjust: (w, g) =>
      g.actions[0] === GNASHING_FANG
        ? 1
        : g.actions[0] === LION_HEART &&
            w.inside.some(
              (c) => c.actionId === BLOODFEST || c.actionId === LION_HEART,
            )
          ? 1
          : 0,
  },
  tincture({
    expect: [
      one(16153),
      per(2, GNASHING_FANG),
      one(25760),
      one(LION_HEART),
      one(16159),
      one(16165),
    ],
  }),
];

// DRK: Blood Weapon and Delirium (drk/modules/BloodWeapon.tsx, Delirium.tsx) and Tincture. Esteem is not
// checked (its evaluator reads Living Shadow's own casts by level).
const SCARLET = 36928;
const COMEUPPANCE = 36929;
const TORCLEAVER = 36930;
const IMPALEMENT = 36931;
// Delirium's three stacks go to the combo or to Impalement (AoE); an Impalement replaces a combo step.
const delirium = (w: AdjustInput, g: Group) => {
  const n = (id: number) => w.inside.filter((c) => c.actionId === id).length;
  const combo = n(SCARLET) + n(COMEUPPANCE) + n(TORCLEAVER);
  const aoe = n(IMPALEMENT);
  const id = g.actions[0];
  if (id === IMPALEMENT) return combo + aoe < 3 ? -(3 - aoe) : -combo;
  if (id === SCARLET && aoe >= 3) return -1;
  if (id === COMEUPPANCE && aoe >= 2) return -1;
  if (id === TORCLEAVER && aoe >= 1) return -1;
  return 0;
};
const DRK: readonly WindowRule[] = [
  {
    key: "bloodWeapon",
    actionId: 3625,
    statuses: [742],
    durationMs: 15000,
    sameTimestamp: true,
    gcds: { expected: 3, stacks: true },
  },
  {
    key: "delirium",
    actionId: 7390,
    statuses: [3836],
    durationMs: 15000,
    sameTimestamp: true,
    expect: [
      one(SCARLET),
      one(COMEUPPANCE),
      one(TORCLEAVER),
      per(3, IMPALEMENT),
    ],
    adjust: delirium,
  },
  tincture({
    expect: [
      per(3, SCARLET, COMEUPPANCE, TORCLEAVER, IMPALEMENT),
      per(2, 7392, 7391),
      per(2, 25757),
      per(1, 3643, 3641),
      one(36932),
      per(5, 16470, 16469),
    ],
    // One Bloodspiller in the opener.
    adjust: (w, g) => (opener(w, 10000) && g.actions[0] === 7392 ? -1 : 0),
  }),
];

// MNK: Riddle of Fire and Brotherhood (mnk/modules/RiddleOfFire.tsx, Brotherhood.tsx). Six-sided Star counts as
// two GCDs. Blitz, Riddle of Wind and drift evaluators are not ported.
const SIX_SIDED_STAR = 16476;
const sixSided = (w: AdjustInput) =>
  -w.inside.filter((c) => c.actionId === SIX_SIDED_STAR).length;
// Meditations and Form Shift are allowed in downtime only.
const inDowntime = (w: AdjustInput, g: Group) =>
  w.inside.filter((c) => g.actions.includes(c.actionId) && w.inDowntime(c.at))
    .length;
const MNK: readonly WindowRule[] = [
  {
    key: "riddleOfFire",
    actionId: 7395,
    statuses: [1181],
    durationMs: 20000,
    gcds: { expected: 11, adjust: sixSided },
    expect: [36940, 36942, 36943, 4262].map((id) => ({
      actions: [id],
      per: 0,
      limit: true,
    })),
    adjust: inDowntime,
  },
  {
    key: "brotherhood",
    actionId: 7396,
    statuses: [1185],
    durationMs: 20000,
    gcds: { expected: 10, adjust: sixSided },
  },
];

// NIN: Kunai's Bane (nin/modules/KunaisBaneWindow.tsx). Mudras are not GCDs here; Ten Chi Jin adds one GCD and
// Tenri Jindo; the opener window has one Raiton fewer and allows one Armor Crush. The debuff goes on the enemy, so
// the window opens at the cast; it lands 1.25 s later and lasts 15 s.
const TEN_CHI_JIN = 7403;
const RAITON = 2267;
const ARMOR_CRUSH = 3563;
const hasTcj = (w: AdjustInput) =>
  w.inside.some((c) => c.actionId === TEN_CHI_JIN);
const NIN: readonly WindowRule[] = [
  {
    key: "kunaisBane",
    actionId: 36958,
    statuses: [],
    fromCasts: [36958],
    durationMs: 16250,
    ignore: [2259, 18805, 2261, 18806, 2263, 18807],
    gcds: { expected: 7, adjust: (w) => (hasTcj(w) ? 1 : 0) },
    expect: [
      per(1, 16492, 16491),
      per(2, RAITON),
      one(3566),
      one(36961),
      { actions: [ARMOR_CRUSH], per: 0, limit: true },
    ],
    adjust: (w, g) => {
      const early = w.fromMs <= 12000;
      if (g.actions[0] === RAITON) return early ? -1 : 0;
      if (g.actions[0] === 36961) return hasTcj(w) ? 0 : -1;
      if (g.actions[0] === ARMOR_CRUSH) return early ? 1 : 0;
      return 0;
    },
  },
];

// PCT: Starry Muse (pct/modules/StarryMuse.tsx, 7.3): no additive spells under it.
const PCT: readonly WindowRule[] = [
  {
    key: "starryMuse",
    actionId: 34675,
    statuses: [3685],
    durationMs: 20000,
    ignore: [34682],
    expect: [34650, 34651, 34652, 34656, 34657, 34658, 34662].map((id) => ({
      actions: [id],
      per: 0,
      limit: true,
    })),
  },
];

// SMN: Searing Light (smn/modules/SearingLight.tsx).
const SMN: readonly WindowRule[] = [
  {
    key: "searingLight",
    actionId: 25801,
    statuses: [2703],
    durationMs: 30000,
    expect: [one(36991)],
  },
];

// VPR: Reawaken, Serpent's Ire (vpr/modules/Reawaken.tsx, SerpentsIre.tsx) and Tincture.
const REAWAKEN = 34626;
const OUROBOROS = 34631;
const ireOpener = (w: AdjustInput) => (opener(w, 30000) ? -1 : 0);
const VPR: readonly WindowRule[] = [
  {
    key: "reawaken",
    actionId: REAWAKEN,
    statuses: [3670],
    durationMs: 30000,
    sameTimestamp: true,
    track: [
      REAWAKEN,
      34627,
      34628,
      34629,
      34630,
      34640,
      34641,
      34642,
      34643,
      OUROBOROS,
      34633,
      34644,
      34645,
    ],
    expect: [
      per(4, 34627, 34628, 34629, 34630),
      per(4, 34640, 34641, 34642, 34643),
      one(OUROBOROS),
    ],
  },
  {
    key: "serpentsIre",
    actionId: 34647,
    statuses: [],
    fromCasts: [34647],
    durationMs: 30000,
    expect: [per(2, REAWAKEN), per(2, OUROBOROS)],
    adjust: ireOpener,
  },
  tincture({
    expect: [per(2, REAWAKEN), per(2, OUROBOROS)],
    adjust: ireOpener,
  }),
];

// AST: Divination (ast/modules/Divination.tsx) and Tincture; cards and Lightspeed are in ast.ts.
const AST: readonly WindowRule[] = [
  {
    key: "divination",
    actionId: 16552,
    statuses: [1878],
    durationMs: 20000,
    gcds: { expected: 8 },
    expect: [one(7444), one(37029), one(16554)],
  },
  tincture({
    track: [25871, 16554, 25872, 25874, 7444, 7439, 16552, 37029],
    expect: [one(16554), one(16552), one(37029), one(7444)],
  }),
];

// DNC: Technical Finish (dnc/modules/Technicalities.tsx) opens at the finish for the buff's 20 s. Last Dance and
// Saber Dance may fall one short when no basic GCD was used. Dance correctness is not ported.
const BASIC = [15989, 15991, 15990, 15993, 15995, 15994];
const DNC: readonly WindowRule[] = [
  {
    key: "technicalFinish",
    actionId: 16004,
    statuses: [],
    fromCasts: [16004, 16193, 16194, 16195, 16196],
    durationMs: 20000,
    ignore: [7, 16000, 15999, 16001, 16002, 16004, 16193, 16194, 16195, 16196],
    gcds: { expected: 8 },
    expect: [
      ...[36985, 36984, 25792, 25790].map(one),
      per(4, 36983, 16005),
      one(25791),
      ...BASIC.map((id) => ({ actions: [id], per: 0, limit: true })),
    ],
    adjust: (w, g) => {
      if (!g.actions.includes(36983)) return 0;
      if (
        w.inside.filter((c) => g.actions.includes(c.actionId)).length >= g.per
      )
        return 0;
      return w.inside.some((c) => c.gcd && BASIC.includes(c.actionId)) ? 0 : -1;
    },
  },
];

// BRD: the burst (all of Raging Strikes, Battle Voice, Radiant Finale; brd/modules/BuffWindows/BurstWindow.tsx),
// Army's Muse and the three buffs alone (MuseBuffWindow). A GCD under Army's Muse adds one to the expectation.
// Iron Jaws is expected once per enemy the player hit in the window (adjustExpectedBarrageIronJawsCount).
const ARMYS_MUSE = 1932;
const museGcds = (w: AdjustInput, least: number) =>
  w
    .spansOf(ARMYS_MUSE)
    .some(
      ([a, b]) =>
        w.inside.filter((c) => c.gcd && c.at > a && c.at < b).length >= least,
    )
    ? 1
    : 0;
const muse = (key: string, actionId: number, status: number): WindowRule => ({
  key,
  actionId,
  statuses: [status],
  durationMs: 20000,
  gcds: { expected: 8, adjust: (w) => museGcds(w, 1) },
});
const BRD: readonly WindowRule[] = [
  {
    key: "burst",
    actionId: 0,
    statuses: [125, 141, 2964],
    all: true,
    durationMs: 20000,
    gcds: { expected: 7, required: true, adjust: (w) => museGcds(w, 2) },
    expect: [
      { actions: [107], per: 1, statusEnds: 128, after: [7409, 16494] },
      one(3560),
      one(16496),
      one(25784),
      one(36977),
      one(36976),
      one(3558),
      one(3562),
      per(3, 36975, 117),
    ],
    // The first Apex Arrow takes about a minute to fill.
    adjust: (w, g) => {
      if (g.actions[0] === 3560)
        return Math.max(
          0,
          new Set(w.inside.flatMap((c) => c.enemies ?? [])).size - 1,
        );
      return opener(w, 60000) &&
        (g.actions[0] === 16496 || g.actions[0] === 25784)
        ? -1
        : 0;
    },
  },
  {
    key: "armysMuse",
    actionId: 0,
    statuses: [ARMYS_MUSE],
    durationMs: 10000,
    gcds: { expected: 5, required: true },
  },
  muse("ragingStrikes", 101, 125),
  muse("battleVoice", 118, 141),
  muse("radiantFinale", 25785, 2964),
];

// Rules that changed in 7.4 (same modules, same commit): Manafication no longer has a window to fill, and every
// No Mercy should hold Lion Heart, as Bloodfest comes back as often.
const RDM_7_4: readonly WindowRule[] = [];
const GNB_7_4: readonly WindowRule[] = GNB.map((rule) =>
  rule.key === "noMercy"
    ? {
        ...rule,
        expect: (rule.expect ?? []).map((g) =>
          g.actions[0] === LION_HEART ? one(LION_HEART) : g,
        ),
        adjust: (_, g) => (g.actions[0] === GNASHING_FANG ? 1 : 0),
      }
    : rule,
);

// Before 7.1 Geirskogul gave three Nastronds, all expected in each window (same modules, commit 20acf40a).
const DRG_7_0: readonly WindowRule[] = DRG.map((rule) => ({
  ...rule,
  expect: (rule.expect ?? []).map((g) =>
    g.actions[0] === NASTROND ? per(3, NASTROND) : g,
  ),
}));
// In 7.2 alone a Starry Muse may hold one additive spell, so there is nothing to limit.
const PCT_7_2: readonly WindowRule[] = [];

export const JOB_WINDOWS: Readonly<Record<string, readonly WindowRule[]>> = {
  PLD: [
    ...PLD,
    tincture({
      gcds: { expected: 12 },
      expect: [
        one(25747),
        one(23),
        one(3538),
        one(CONFITEOR),
        ...BLADES.map(one),
        one(HOLY_SPIRIT),
      ],
    }),
  ],
  DRG,
  RPR,
  SAM,
  SGE,
  RDM,
  WHM,
  WAR,
  MCH,
  GNB,
  DRK,
  MNK,
  NIN,
  PCT,
  SMN,
  VPR,
  AST,
  DNC,
  BRD,
};

// A job's window rules in a game version; undefined for a job without any.
export const jobWindowRules = (
  job: string,
  patch?: Patch,
): readonly WindowRule[] | undefined => {
  if (job === "RDM" && since(patch, "7.4")) return RDM_7_4;
  if (job === "GNB" && since(patch, "7.4")) return GNB_7_4;
  if (job === "DRG" && !since(patch, "7.1")) return DRG_7_0;
  if (job === "PCT" && patch === "7.2") return PCT_7_2;
  return JOB_WINDOWS[job];
};

// 3+ scored real level 100 PvE windows, matched by an independent script that caught a planted error.
export const VERIFIED: ReadonlySet<string> = new Set([
  "PLD.fightOrFlight",
  "PLD.requiescat",
  "PLD.tincture",
  "DRG.battleLitany",
  "DRG.lanceCharge",
  "DRG.lifeOfTheDragon",
  "RPR.arcaneCircle",
  "RPR.enshroud",
  "SAM.meikyoShisui",
  "SGE.zoe",
  "RDM.manafication",
  "WHM.tincture",
  "WAR.tincture",
  "DRK.bloodWeapon",
  "DRK.delirium",
  "MNK.riddleOfFire",
  "MNK.brotherhood",
  "PCT.starryMuse",
  "GNB.noMercy",
  "DNC.technicalFinish",
  "NIN.kunaisBane",
  "VPR.reawaken",
  "VPR.serpentsIre",
  "BRD.burst",
  "BRD.armysMuse",
  "BRD.ragingStrikes",
  "BRD.battleVoice",
  "BRD.radiantFinale",
]);
