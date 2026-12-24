import type { GaugeRule, GaugeSpec, GaugeValues, Trigger } from "./gauges";
import type { Versioned } from "./patch-data";

// Job gauge rules per job abbreviation, from xivanalysis gauge modules (MIT, commit 9ff56fb; see third-party/xivanalysis)
// read for patch 7.3, plus own designs for Aetherflow and Astrologian cards. Ids are 7.3 action and status ids.

export type JobGauges = Readonly<{
  gauges: readonly GaugeSpec[];
  // Gauges a cast log cannot rebuild; the message key (gaugeMissing.<key>) says why.
  missing?: string;
}>;

// A rule's change to the gauge at a cast, at a cast that dealt damage, or at one that landed a combo step.
const on =
  (trigger: Trigger) =>
  (delta: number, ...ids: number[]): GaugeRule => ({ ids, on: trigger, delta });
const cast = on("cast");
const hit = on("hit");
const combo = on("combo");
const gauge = (
  key: string,
  max: number,
  rules: readonly GaugeRule[],
  rest: Partial<GaugeSpec> = {},
): GaugeSpec => ({ key, max, rules, ...rest });

const INNER_RELEASE = 1177;
const DELIRIUM = 3836;
// Delirium below level 96, where it frees Bloodspiller and Quietus themselves.
const DELIRIUM_LOW = 1972;
const BLOOD_WEAPON = 742;
const HYPERCHARGED = 3864;
const MEDITATE = 1231;
const IDEAL_HOST = 3905;
const READY_TO_REAWAKEN = 3671;
const FORMLESS_FIST = 2513;
const PERFECT_BALANCE = 110;
const OPO_OPO_FORM = 107;
const DISSIPATION = 791;
const SUBTRACTIVE_SPECTRUM = 3690;
const MAGICKED_SWORDPLAY = 3875;
const READY_TO_RAISE = 5051;

// Red Mage: a gain to the lower mana is halved while the other is more than 30 above it (xivanalysis ManaGauge).
const IMBALANCE = 30;
const mana = (key: string, other: string, gains: readonly GaugeRule[]) =>
  gauge(key, 100, [
    ...[
      ...gains,
      hit(2, 7503, 7524, 37004), // Jolt I-III
      hit(3, 7509, 16526, 37006), // Scatter, Impact, Grand Impact
      hit(4, 16530, 25858), // Scorch, Resolution
    ].map((r) => ({
      ...r,
      halveIf: ({ [key]: own = 0, [other]: high = 0 }: GaugeValues) =>
        own > 0 && high - own > IMBALANCE,
    })),
    ...[
      cast(-5, 16528), // Enchanted Reprise
      cast(-20, 7530, 7527, 45960), // Moulinet, Riposte
      cast(-15, 37002, 37003, 7528, 7529, 45961, 45962), // Moulinet II-III, Zwerchhau, Redoublement
    ].map((r) => ({ ...r, freeWith: [MAGICKED_SWORDPLAY] })),
  ]);

// Aetherflow-spending actions shared by Scholar's two gauges: Energy Drain, Lustrate, Indomitability,
// Sacred Soil, Excogitation.
const SCH_SPENDERS = [167, 189, 3583, 188, 7434];
const DOUBLE_DOWN = 25760;
const BLOODFEST = 16164;
const lilies = (initial?: number): readonly GaugeSpec[] => {
  const start = initial === undefined ? {} : { initial };
  return [
    gauge("lily", 3, [cast(-1, 16534, 16531)], {
      ...start,
      tick: { everyMs: 20000, amount: 1, pauseAtCap: true },
    }),
    gauge("blood-lily", 3, [cast(1, 16534, 16531), cast(-3, 16535)], start),
  ];
};
const cartridges = (
  doubleDown: number,
  rest?: Partial<GaugeSpec>,
): readonly GaugeSpec[] => [
  gauge(
    "cartridge",
    3,
    [
      combo(1, 16145, 16149),
      ...(rest?.raise ? [] : [cast(3, BLOODFEST)]),
      cast(-1, 16162, 16163, 16146),
      cast(-doubleDown, DOUBLE_DOWN),
    ],
    rest,
  ),
];

export const JOB_GAUGES: Readonly<Record<string, JobGauges>> = {
  // Oath starts full; auto attacks +5; Sheltron, Intervention, Cover, Holy Sheltron -50.
  PLD: {
    gauges: [
      gauge("oath", 100, [cast(5, 7), cast(-50, 3542, 7382, 27, 25746)], {
        initial: 100,
      }),
    ],
  },
  // The three Fury gauges (xivanalysis Balls). Chakra is not rebuilt.
  MNK: {
    gauges: [
      gauge("opo", 1, [
        {
          ...cast(1, 74),
          onlyWith: [FORMLESS_FIST, PERFECT_BALANCE, OPO_OPO_FORM],
        },
        { ...cast(-1, 53, 36945), ifAny: true },
      ]),
      gauge("raptor", 1, [
        cast(1, 61),
        { ...cast(-1, 54, 36946), ifAny: true },
      ]),
      gauge("coeurl", 2, [
        cast(2, 66),
        { ...cast(-1, 56, 36947), ifAny: true },
      ]),
    ],
    missing: "chakra",
  },
  WAR: {
    gauges: [
      gauge("beast", 100, [
        combo(10, 37, 45),
        combo(20, 42, 16462),
        cast(50, 52),
        { ...cast(-50, 3549, 3550, 16463, 16465), freeWith: [INNER_RELEASE] },
      ]),
    ],
  },
  // Firstminds' Focus.
  DRG: {
    gauges: [gauge("focus", 2, [cast(1, 16479, 25770), cast(-2, 25773)])],
  },
  BRD: { gauges: [], missing: "brd" },
  // Lilies every 20 s from the window start (before 7.4), stopped at three; Blood Lily.
  WHM: { gauges: lilies() },
  // Polyglot every 30 s (assumes an element is held from the start); Amplifier; Xenoglossy, Foul.
  BLM: {
    gauges: [
      gauge("polyglot", 3, [cast(1, 25796), cast(-1, 16507, 7422)], {
        tick: { everyMs: 30000, amount: 1 },
      }),
    ],
  },
  // Own design: Energy Drain and Energy Siphon refill two Aetherflow; Fester, Necrotize, Painflare spend one.
  SMN: {
    gauges: [
      gauge("aetherflow", 2, [
        { ...cast(2, 16508, 16510), refill: true },
        cast(-1, 181, 36990, 3578),
      ]),
    ],
  },
  // Aetherflow (own design: Aetherflow and Dissipation refill three) and the Faerie Gauge.
  SCH: {
    gauges: [
      gauge("aetherflow", 3, [
        { ...cast(3, 166, 3587), refill: true },
        cast(-1, ...SCH_SPENDERS),
      ]),
      gauge("faerie", 100, [
        { ...cast(10, ...SCH_SPENDERS), skipWith: [DISSIPATION] },
        // Fey Blessing costs 10; Aetherpact drains while it lasts, counted as spending everything.
        cast(-10, 16543),
        { ...cast(-10, 7437), all: true },
      ]),
    ],
  },
  NIN: {
    gauges: [
      gauge("ninki", 100, [
        // Spinning Edge and Death Blossom start a combo, so they count on a hit.
        hit(5, 2240, 2254),
        combo(5, 2242, 16488),
        combo(15, 2255, 3563),
        hit(5, 25777, 25778, 2247),
        hit(40, 2248, 36957),
        cast(50, 16489),
        cast(-50, 7402, 36960, 7401, 36959, 16493),
        // Bunshin's shadow: +5 per hit.
        { ids: [], on: "pet-hit", delta: 5 },
      ]),
      gauge("kazematoi", 5, [
        combo(2, 3563),
        { ...combo(-1, 2255), ifAny: true },
      ]),
    ],
  },
  MCH: {
    gauges: [
      gauge("heat", 100, [
        hit(5, 7411, 2870),
        combo(5, 7412, 7413),
        hit(10, 25786),
        { ...cast(-50, 17209), skipWith: [HYPERCHARGED] },
      ]),
      gauge("battery", 100, [
        combo(10, 7413),
        // Hot Shot and Rook Autoturret are Air Anchor and Automaton Queen below levels 76 and 80.
        hit(20, 2872, 16500, 25788, 36981),
        { ...cast(-50, 2864, 16501), all: true },
      ]),
    ],
  },
  DRK: {
    gauges: [
      gauge(
        "blood",
        100,
        [
          combo(20, 3632, 16468),
          { ...cast(-50, 7391, 7392), freeWith: [DELIRIUM, DELIRIUM_LOW] },
        ],
        { gcdWhile: { statuses: [BLOOD_WEAPON], amount: 10 } },
      ),
      // Flood and Edge of Shadow, and of Darkness below level 74.
      gauge("darkside", 60000, [cast(30000, 16466, 16467, 16469, 16470)], {
        timer: true,
      }),
    ],
  },
  // Own design: a draw gives four cards (three plus a crown); a new draw loses what was left.
  AST: {
    gauges: [
      gauge("cards", 4, [
        { ...cast(4, 37017, 37018), refill: true },
        cast(-1, 37023, 37024, 37025, 37026, 37027, 37028, 7444, 7445),
      ]),
    ],
  },
  // Meditate ticks every 3 s, at most five. Third Eye gains are not rebuilt.
  SAM: {
    gauges: [
      gauge(
        "kenki",
        100,
        [
          // Fuga is Fuko below level 86.
          cast(5, 7477, 36963, 7483),
          combo(5, 7478, 7479),
          cast(10, 7486, 25780),
          combo(10, 7482, 7481, 7484, 7485),
          combo(15, 7480),
          cast(50, 16482),
          cast(-50, 36964),
          cast(-25, 7496, 7491, 7490, 16481),
          cast(-10, 7492, 7493),
        ],
        { statusTick: { status: MEDITATE, everyMs: 3000, amount: 10, max: 5 } },
      ),
      gauge(
        "meditation",
        3,
        [cast(1, 7489, 7488, 7487, 25781, 36965, 36966), cast(-3, 16487)],
        { statusTick: { status: MEDITATE, everyMs: 3000, amount: 1, max: 5 } },
      ),
    ],
  },
  RDM: {
    gauges: [
      // Veraero I-III, Verstone, Verholy; Verthunder I-III, Verfire, Verflare.
      mana("white", "black", [
        hit(6, 7507, 25856),
        hit(7, 16525),
        hit(5, 7511),
        hit(11, 7526),
      ]),
      mana("black", "white", [
        hit(6, 7505, 25855),
        hit(7, 16524),
        hit(5, 7510),
        hit(11, 7525),
      ]),
    ],
  },
  GNB: { gauges: cartridges(1) },
  DNC: { gauges: [], missing: "dnc" },
  RPR: {
    gauges: [
      gauge("soul", 100, [
        cast(10, 24373, 24386, 24388),
        // Spinning Scythe can hit nothing, and then the game gives no Soul.
        hit(10, 24376),
        combo(10, 24374, 24375, 24377),
        cast(50, 24380, 24381),
        cast(-50, 24389, 24392, 24390, 24391, 24393),
      ]),
      gauge("shroud", 100, [
        cast(10, 24382, 36970, 24383, 36971, 24384, 36972),
        { ...cast(-50, 24394), freeWith: [IDEAL_HOST] },
      ]),
    ],
  },
  // Addersgall starts full, every 20 s, stopped at three; Rhizomata +1. Addersting needs shield data.
  SGE: {
    gauges: [
      gauge(
        "addersgall",
        3,
        [cast(-1, 24296, 24299, 24298, 24303), cast(1, 24309)],
        {
          initial: 3,
          tick: { everyMs: 20000, amount: 1, pauseAtCap: true },
        },
      ),
    ],
  },
  VPR: {
    gauges: [
      gauge("coil", 3, [cast(1, 34620, 34623, 34647), cast(-1, 34633)]),
      gauge("offerings", 100, [
        cast(5, 34621, 34622, 34624, 34625),
        cast(10, 34613, 34612, 34611, 34610, 34618, 34619),
        { ...cast(-50, 34626), skipWith: [READY_TO_REAWAKEN] },
      ]),
    ],
  },
  // Palette Gauge and paint (white and black counted together).
  PCT: {
    gauges: [
      gauge("palette", 100, [
        hit(25, 34652, 34658),
        { ...cast(-50, 34683), skipWith: [SUBTRACTIVE_SPECTRUM] },
      ]),
      gauge("paint", 5, [
        hit(1, 34652, 34658, 34655, 34661, 34688),
        cast(-1, 34662, 34663),
      ]),
    ],
  },
};

// The gauges of a job in versions where they differ from the table (xivanalysis whm Lilies.tsx, gnb Ammo.tsx).
export const GAUGE_CHANGES: readonly Versioned<string, readonly GaugeSpec[]>[] =
  [
    // White Mage starts with both gauges full.
    { key: "WHM", from: "7.4", value: lilies(3) },
    // Bloodfest's status gives the cartridges and raises the cap to 6; Double Down costs 2.
    {
      key: "GNB",
      from: "7.4",
      value: cartridges(2, {
        raise: { status: READY_TO_RAISE, max: 6, amount: 3 },
      }),
    },
    { key: "GNB", before: "7.1", value: cartridges(2) },
  ];

// Gauges a synced player does not have, or has with other numbers, under a level (traits and tooltips, 7.3). For one
// gauge the highest level comes first, so the lowest that applies wins. amount: what some actions give (0: nothing).
export const GAUGE_LEVELS: readonly Readonly<{
  job: string;
  gauge: string;
  below: number;
  absent?: true;
  max?: number;
  amount?: Readonly<{ ids: readonly number[]; delta: number }>;
  raise?: Readonly<{ max: number; amount: number }>;
}>[] = [
  { job: "DRG", gauge: "focus", below: 90, absent: true },
  { job: "WHM", gauge: "blood-lily", below: 74, absent: true },
  { job: "SAM", gauge: "meditation", below: 80, absent: true },
  { job: "RPR", gauge: "shroud", below: 80, absent: true },
  { job: "VPR", gauge: "coil", below: 82, absent: true },
  { job: "VPR", gauge: "offerings", below: 90, absent: true },
  { job: "PCT", gauge: "paint", below: 80, absent: true },
  { job: "WAR", gauge: "beast", below: 74, amount: { ids: [16462], delta: 0 } }, // Mythril Tempest
  { job: "BLM", gauge: "polyglot", below: 98, max: 2 },
  { job: "BLM", gauge: "polyglot", below: 80, max: 1 },
  {
    job: "NIN",
    gauge: "ninki",
    below: 84,
    amount: { ids: [2255, 3563], delta: 10 },
  }, // Aeolian Edge, Armor Crush
  {
    job: "NIN",
    gauge: "ninki",
    below: 78,
    amount: { ids: [2255, 3563], delta: 5 },
  },
  {
    job: "GNB",
    gauge: "cartridge",
    below: 88,
    max: 2,
    amount: { ids: [BLOODFEST], delta: 2 },
    raise: { max: 4, amount: 2 },
  },
  { job: "VPR", gauge: "coil", below: 88, max: 2 },
];
