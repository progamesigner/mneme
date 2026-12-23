// Job gauge rules per job abbreviation, from xivanalysis gauge modules (MIT, commit 9ff56fb; see third-party/xivanalysis)
// read for patch 7.3, plus own designs for Aetherflow and Astrologian cards. Ids are 7.3 action and status ids.
import {
  type GaugeGain,
  type GaugeSpec,
  type GaugeTrack,
  type GaugeValues,
  simulateGauges,
} from "./gauges";
import { MAX_LEVEL, MIN_LEVEL } from "./level";
import { checksFrom, jobKnown, type Patch, since } from "./patch";
import { type OwnStatus, pvpWindow, type WindowReport } from "./report";

export type JobGauges = Readonly<{
  gauges: readonly GaugeSpec[];
  // Gauges a cast log cannot rebuild; the message key (gaugeMissing.<key>) says why.
  missing?: string;
}>;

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

// Red Mage: a gain to the lower mana is halved while the other is more than 30 above it (xivanalysis ManaGauge).
const IMBALANCE = 30;
const lowBy = (low: string, high: string) => (v: GaugeValues) =>
  (v[low] ?? 0) > 0 && (v[high] ?? 0) - (v[low] ?? 0) > IMBALANCE;
const whiteLow = lowBy("white", "black");
const blackLow = lowBy("black", "white");
const MANA: readonly (readonly [number[], number, number])[] = [
  // [action ids, white, black]: Veraero I-III, Verstone, Verholy; Verthunder I-III, Verfire, Verflare.
  [[7507, 25856], 6, 0],
  [[16525], 7, 0],
  [[7511], 5, 0],
  [[7526], 11, 0],
  [[7505, 25855], 0, 6],
  [[16524], 0, 7],
  [[7510], 0, 5],
  [[7525], 0, 11],
  // Jolt I-III; Scatter, Impact, Grand Impact; Scorch, Resolution.
  [[7503, 7524, 37004], 2, 2],
  [[7509, 16526, 37006], 3, 3],
  [[16530, 25858], 4, 4],
];
// Enchanted Reprise; Moulinet I-III; Riposte, Zwerchhau, Redoublement.
const MANA_COST: readonly (readonly [number[], number])[] = [
  [[16528], 5],
  [[7530, 7527, 45960], 20],
  [[37002, 37003, 7528, 7529, 45961, 45962], 15],
];
const mana = (key: "white" | "black"): GaugeSpec => ({
  key,
  max: 100,
  rules: [
    ...MANA.flatMap(([ids, white, black]) => {
      const delta = key === "white" ? white : black;
      return delta
        ? [
            {
              ids,
              on: "hit" as const,
              delta,
              halveIf: key === "white" ? whiteLow : blackLow,
            },
          ]
        : [];
    }),
    ...MANA_COST.map(([ids, cost]) => ({
      ids,
      on: "cast" as const,
      delta: -cost,
      freeWith: [MAGICKED_SWORDPLAY],
    })),
  ],
});

// Aetherflow-spending actions shared by Scholar's two gauges: Energy Drain, Lustrate, Indomitability,
// Sacred Soil, Excogitation.
const SCH_SPENDERS = [167, 189, 3583, 188, 7434];

export const JOB_GAUGES: Readonly<Record<string, JobGauges>> = {
  // Paladin: Oath starts full; auto attacks +5; Sheltron, Intervention, Cover, Holy Sheltron -50.
  PLD: {
    gauges: [
      {
        key: "oath",
        max: 100,
        initial: 100,
        rules: [
          { ids: [7], on: "cast", delta: 5 },
          { ids: [3542, 7382, 27, 25746], on: "cast", delta: -50 },
        ],
      },
    ],
  },
  // Monk: the three Fury gauges (xivanalysis Balls). Chakra is not rebuilt.
  MNK: {
    gauges: [
      {
        key: "opo",
        max: 1,
        rules: [
          {
            ids: [74],
            on: "cast",
            delta: 1,
            onlyWith: [FORMLESS_FIST, PERFECT_BALANCE, OPO_OPO_FORM],
          },
          { ids: [53, 36945], on: "cast", delta: -1, ifAny: true },
        ],
      },
      {
        key: "raptor",
        max: 1,
        rules: [
          { ids: [61], on: "cast", delta: 1 },
          { ids: [54, 36946], on: "cast", delta: -1, ifAny: true },
        ],
      },
      {
        key: "coeurl",
        max: 2,
        rules: [
          { ids: [66], on: "cast", delta: 2 },
          { ids: [56, 36947], on: "cast", delta: -1, ifAny: true },
        ],
      },
    ],
    missing: "chakra",
  },
  // Warrior: Beast Gauge.
  WAR: {
    gauges: [
      {
        key: "beast",
        max: 100,
        rules: [
          { ids: [37, 45], on: "combo", delta: 10 },
          { ids: [42, 16462], on: "combo", delta: 20 },
          { ids: [52], on: "cast", delta: 50 },
          {
            ids: [3549, 3550, 16463, 16465],
            on: "cast",
            delta: -50,
            freeWith: [INNER_RELEASE],
          },
        ],
      },
    ],
  },
  // Dragoon: Firstminds' Focus.
  DRG: {
    gauges: [
      {
        key: "focus",
        max: 2,
        rules: [
          { ids: [16479, 25770], on: "cast", delta: 1 },
          { ids: [25773], on: "cast", delta: -2 },
        ],
      },
    ],
  },
  BRD: {
    gauges: [],
    missing: "brd",
  },
  // White Mage: lilies every 20 s from the window start (before 7.4), stopped at three; Blood Lily.
  WHM: {
    gauges: [
      {
        key: "lily",
        max: 3,
        rules: [{ ids: [16534, 16531], on: "cast", delta: -1 }],
        tick: { everyMs: 20000, amount: 1, pauseAtCap: true },
      },
      {
        key: "blood-lily",
        max: 3,
        rules: [
          { ids: [16534, 16531], on: "cast", delta: 1 },
          { ids: [16535], on: "cast", delta: -3 },
        ],
      },
    ],
  },
  // Black Mage: Polyglot every 30 s (assumes an element is held from the start); Amplifier; Xenoglossy, Foul.
  BLM: {
    gauges: [
      {
        key: "polyglot",
        max: 3,
        rules: [
          { ids: [25796], on: "cast", delta: 1 },
          { ids: [16507, 7422], on: "cast", delta: -1 },
        ],
        tick: { everyMs: 30000, amount: 1 },
      },
    ],
  },
  // Summoner (own design): Energy Drain and Energy Siphon refill two Aetherflow; Fester, Necrotize, Painflare spend one.
  SMN: {
    gauges: [
      {
        key: "aetherflow",
        max: 2,
        rules: [
          { ids: [16508, 16510], on: "cast", delta: 2, refill: true },
          { ids: [181, 36990, 3578], on: "cast", delta: -1 },
        ],
      },
    ],
  },
  // Scholar: Aetherflow (own design: Aetherflow and Dissipation refill three) and the Faerie Gauge.
  SCH: {
    gauges: [
      {
        key: "aetherflow",
        max: 3,
        rules: [
          { ids: [166, 3587], on: "cast", delta: 3, refill: true },
          { ids: SCH_SPENDERS, on: "cast", delta: -1 },
        ],
      },
      {
        key: "faerie",
        max: 100,
        rules: [
          { ids: SCH_SPENDERS, on: "cast", delta: 10, skipWith: [DISSIPATION] },
          // Fey Blessing costs 10; Aetherpact drains while it lasts, counted as spending everything.
          { ids: [16543], on: "cast", delta: -10 },
          { ids: [7437], on: "cast", delta: -10, all: true },
        ],
      },
    ],
  },
  NIN: {
    gauges: [
      {
        key: "ninki",
        max: 100,
        rules: [
          // Spinning Edge and Death Blossom start a combo, so they count on a hit.
          { ids: [2240, 2254], on: "hit", delta: 5 },
          { ids: [2242, 16488], on: "combo", delta: 5 },
          { ids: [2255, 3563], on: "combo", delta: 15 },
          { ids: [25777, 25778, 2247], on: "hit", delta: 5 },
          { ids: [2248, 36957], on: "hit", delta: 40 },
          { ids: [16489], on: "cast", delta: 50 },
          {
            ids: [7402, 36960, 7401, 36959, 16493],
            on: "cast",
            delta: -50,
          },
          // Bunshin's shadow: +5 per hit.
          { ids: [], on: "pet-hit", delta: 5 },
        ],
      },
      {
        key: "kazematoi",
        max: 5,
        rules: [
          { ids: [3563], on: "combo", delta: 2 },
          { ids: [2255], on: "combo", delta: -1, ifAny: true },
        ],
      },
    ],
  },
  // Machinist: Heat and Battery.
  MCH: {
    gauges: [
      {
        key: "heat",
        max: 100,
        rules: [
          { ids: [7411, 2870], on: "hit", delta: 5 },
          { ids: [7412, 7413], on: "combo", delta: 5 },
          { ids: [25786], on: "hit", delta: 10 },
          { ids: [17209], on: "cast", delta: -50, skipWith: [HYPERCHARGED] },
        ],
      },
      {
        key: "battery",
        max: 100,
        rules: [
          { ids: [7413], on: "combo", delta: 10 },
          // Hot Shot and Rook Autoturret are Air Anchor and Automaton Queen below levels 76 and 80.
          { ids: [2872, 16500, 25788, 36981], on: "hit", delta: 20 },
          { ids: [2864, 16501], on: "cast", delta: -50, all: true },
        ],
      },
    ],
  },
  // Dark Knight: Blood Gauge and Darkside.
  DRK: {
    gauges: [
      {
        key: "blood",
        max: 100,
        rules: [
          { ids: [3632, 16468], on: "combo", delta: 20 },
          {
            ids: [7391, 7392],
            on: "cast",
            delta: -50,
            freeWith: [DELIRIUM, DELIRIUM_LOW],
          },
        ],
        gcdWhile: { statuses: [BLOOD_WEAPON], amount: 10 },
      },
      {
        key: "darkside",
        max: 60000,
        timer: true,
        // Flood and Edge of Shadow, and of Darkness below level 74.
        rules: [
          { ids: [16466, 16467, 16469, 16470], on: "cast", delta: 30000 },
        ],
      },
    ],
  },
  // Astrologian (own design): a draw gives four cards (three plus a crown); a new draw loses what was left.
  AST: {
    gauges: [
      {
        key: "cards",
        max: 4,
        rules: [
          { ids: [37017, 37018], on: "cast", delta: 4, refill: true },
          {
            ids: [37023, 37024, 37025, 37026, 37027, 37028, 7444, 7445],
            on: "cast",
            delta: -1,
          },
        ],
      },
    ],
  },
  // Samurai: Kenki and Meditation; Meditate ticks every 3 s, at most five. Third Eye gains are not rebuilt.
  SAM: {
    gauges: [
      {
        key: "kenki",
        max: 100,
        rules: [
          // Fuga is Fuko below level 86.
          { ids: [7477, 36963, 7483], on: "cast", delta: 5 },
          { ids: [7478, 7479], on: "combo", delta: 5 },
          { ids: [7486, 25780], on: "cast", delta: 10 },
          { ids: [7482, 7481, 7484, 7485], on: "combo", delta: 10 },
          { ids: [7480], on: "combo", delta: 15 },
          { ids: [16482], on: "cast", delta: 50 },
          { ids: [36964], on: "cast", delta: -50 },
          { ids: [7496, 7491, 7490, 16481], on: "cast", delta: -25 },
          { ids: [7492, 7493], on: "cast", delta: -10 },
        ],
        statusTick: { status: MEDITATE, everyMs: 3000, amount: 10, max: 5 },
      },
      {
        key: "meditation",
        max: 3,
        rules: [
          {
            ids: [7489, 7488, 7487, 25781, 36965, 36966],
            on: "cast",
            delta: 1,
          },
          { ids: [16487], on: "cast", delta: -3 },
        ],
        statusTick: { status: MEDITATE, everyMs: 3000, amount: 1, max: 5 },
      },
    ],
  },
  RDM: { gauges: [mana("white"), mana("black")] },
  // Gunbreaker: cartridges (Bloodfest +3 and Double Down -1 as in 7.2-7.3).
  GNB: {
    gauges: [
      {
        key: "cartridge",
        max: 3,
        rules: [
          { ids: [16145, 16149], on: "combo", delta: 1 },
          { ids: [16164], on: "cast", delta: 3 },
          { ids: [16162, 16163, 16146, 25760], on: "cast", delta: -1 },
        ],
      },
    ],
  },
  DNC: {
    gauges: [],
    missing: "dnc",
  },
  // Reaper: Soul and Shroud.
  RPR: {
    gauges: [
      {
        key: "soul",
        max: 100,
        rules: [
          { ids: [24373, 24386, 24388], on: "cast", delta: 10 },
          // Spinning Scythe can hit nothing, and then the game gives no Soul.
          { ids: [24376], on: "hit", delta: 10 },
          { ids: [24374, 24375, 24377], on: "combo", delta: 10 },
          { ids: [24380, 24381], on: "cast", delta: 50 },
          {
            ids: [24389, 24392, 24390, 24391, 24393],
            on: "cast",
            delta: -50,
          },
        ],
      },
      {
        key: "shroud",
        max: 100,
        rules: [
          {
            ids: [24382, 36970, 24383, 36971, 24384, 36972],
            on: "cast",
            delta: 10,
          },
          { ids: [24394], on: "cast", delta: -50, freeWith: [IDEAL_HOST] },
        ],
      },
    ],
  },
  // Sage: Addersgall starts full, every 20 s, stopped at three; Rhizomata +1. Addersting needs shield data.
  SGE: {
    gauges: [
      {
        key: "addersgall",
        max: 3,
        initial: 3,
        rules: [
          { ids: [24296, 24299, 24298, 24303], on: "cast", delta: -1 },
          { ids: [24309], on: "cast", delta: 1 },
        ],
        tick: { everyMs: 20000, amount: 1, pauseAtCap: true },
      },
    ],
  },
  // Viper: Rattling Coil and Serpent Offerings.
  VPR: {
    gauges: [
      {
        key: "coil",
        max: 3,
        rules: [
          { ids: [34620, 34623, 34647], on: "cast", delta: 1 },
          { ids: [34633], on: "cast", delta: -1 },
        ],
      },
      {
        key: "offerings",
        max: 100,
        rules: [
          { ids: [34621, 34622, 34624, 34625], on: "cast", delta: 5 },
          {
            ids: [34613, 34612, 34611, 34610, 34618, 34619],
            on: "cast",
            delta: 10,
          },
          {
            ids: [34626],
            on: "cast",
            delta: -50,
            skipWith: [READY_TO_REAWAKEN],
          },
        ],
      },
    ],
  },
  // Pictomancer: Palette Gauge and paint (white and black counted together).
  PCT: {
    gauges: [
      {
        key: "palette",
        max: 100,
        rules: [
          { ids: [34652, 34658], on: "hit", delta: 25 },
          {
            ids: [34683],
            on: "cast",
            delta: -50,
            skipWith: [SUBTRACTIVE_SPECTRUM],
          },
        ],
      },
      {
        key: "paint",
        max: 5,
        rules: [
          { ids: [34652, 34658, 34655, 34661, 34688], on: "hit", delta: 1 },
          { ids: [34662, 34663], on: "cast", delta: -1 },
        ],
      },
    ],
  },
};

// One player's rebuilt gauges in a window; undefined for a job without a table or a window without a length.
const DEATHS_DESIGN = 2586;
// Observed in the TC 7.3 logs: the 25 comes 2.0-4.0 s after the debuff ends early or the enemy's HP hits 0.
export const DESIGN_DEATH_MS = 5000;
// A removal this close to the natural end is the debuff running out, not the enemy dying.
const EXPIRY_SLACK_MS = 1000;

// xivanalysis RPR OtherGauges: +10 Soul when an enemy with the player's Death's Design dies. ACT logs the 25 seconds
// after the debuff is gone, so the gain is placed where the debuff ended early (or at the 25 if it was still on),
// once per enemy, and only with a 25 within DESIGN_DEATH_MS.
export function designSoulGains(
  events: readonly OwnStatus[],
  enemyDeaths: readonly Readonly<{ targetId: string; offsetMs: number }>[],
): GaugeGain[] {
  const out: GaugeGain[] = [];
  const done = new Set<string>();
  for (const death of enemyDeaths) {
    if (done.has(death.targetId)) continue;
    let at: number | undefined;
    let open: OwnStatus | undefined;
    for (const e of events) {
      if (
        e.effectId !== DEATHS_DESIGN ||
        e.self ||
        e.targetId !== death.targetId
      )
        continue;
      if (e.at > death.offsetMs) break;
      if (e.kind === "add") {
        open = e;
        continue;
      }
      if (open === undefined) continue;
      const end =
        open.durationMs === undefined ? undefined : open.at + open.durationMs;
      const early = end === undefined || end - e.at >= EXPIRY_SLACK_MS;
      at = early && death.offsetMs - e.at <= DESIGN_DEATH_MS ? e.at : undefined;
      open = undefined;
    }
    if (
      open !== undefined &&
      (open.durationMs === undefined ||
        open.at + open.durationMs >= death.offsetMs)
    )
      at = death.offsetMs;
    if (at === undefined) continue;
    done.add(death.targetId);
    out.push({ at, key: "soul", delta: 10 });
  }
  return out.sort((a, b) => a.at - b.at);
}

// Rules that changed in 7.4 (xivanalysis whm Lilies.tsx, gnb Ammo.tsx, same commit).
const SINCE_7_4: Readonly<Record<string, readonly GaugeSpec[]>> = {
  // White Mage starts with both gauges full.
  WHM: (JOB_GAUGES["WHM"]?.gauges ?? []).map((g) => ({
    ...g,
    initial: g.max,
  })),
  // Gunbreaker: Bloodfest's status gives the cartridges and raises the cap to 6; Double Down costs 2.
  GNB: [
    {
      key: "cartridge",
      max: 3,
      rules: [
        { ids: [16145, 16149], on: "combo", delta: 1 },
        { ids: [16162, 16163, 16146], on: "cast", delta: -1 },
        { ids: [25760], on: "cast", delta: -2 },
      ],
      raise: { status: 5051, max: 6, amount: 3 },
    },
  ],
};

// Before 7.1 Double Down cost two cartridges.
const DOUBLE_DOWN = 25760;
const GNB_7_0 = (JOB_GAUGES["GNB"]?.gauges ?? []).map((g) => ({
  ...g,
  rules: [
    ...g.rules.map((r) => ({
      ...r,
      ids: r.ids.filter((id) => id !== DOUBLE_DOWN),
    })),
    { ids: [DOUBLE_DOWN], on: "cast" as const, delta: -2 },
  ],
}));

// Gauges a job gets above MIN_LEVEL: job and gauge key to the level (traits and tooltips, 7.3).
const FROM_LEVEL: ReadonlyMap<string, number> = new Map([
  ["DRG focus", 90],
  ["WHM blood-lily", 74],
  ["SAM meditation", 80],
  ["RPR shroud", 80],
  ["VPR coil", 82],
  ["VPR offerings", 90],
  ["PCT paint", 80],
]);
// A trait that changes a gauge: under this level the gauge is what the function makes of it (same source).
type Lower = (g: GaugeSpec) => GaugeSpec;
const capped =
  (max: number): Lower =>
  (g) => ({ ...g, max });
const swap =
  (ids: readonly number[], delta: number): Lower =>
  (g) => ({
    ...g,
    rules: g.rules.map((r) =>
      r.ids.some((id) => ids.includes(id)) ? { ...r, delta } : r,
    ),
  });
const MYTHRIL_TEMPEST = 16462;
const BLOODFEST = 16164;
const ARMOR_CRUSH = 3563;
const lower: Readonly<
  Record<string, readonly (readonly [level: number, change: Lower])[]>
> = {
  "WAR beast": [
    [
      74,
      (g) => ({
        ...g,
        rules: g.rules.map((r) => ({
          ...r,
          ids: r.ids.filter((id) => id !== MYTHRIL_TEMPEST),
        })),
      }),
    ],
  ],
  // Highest level first, so the lowest that applies wins.
  "BLM polyglot": [
    [98, capped(2)],
    [80, capped(1)],
  ],
  "NIN ninki": [
    [84, swap([ARMOR_CRUSH], 10)],
    [78, swap([ARMOR_CRUSH], 5)],
  ],
  "GNB cartridge": [
    [
      88,
      (g) => ({
        ...swap([BLOODFEST], 2)(capped(2)(g)),
        ...(g.raise && { raise: { ...g.raise, max: 4, amount: 2 } }),
      }),
    ],
  ],
  "VPR coil": [[88, capped(2)]],
};

// A job's gauges in a game version, at a level from MIN_LEVEL up; undefined for a job without rules.
export function gaugeSpecs(
  job: string,
  patch?: Patch,
  level = MAX_LEVEL,
): readonly GaugeSpec[] | undefined {
  const specs =
    (since(patch, "7.4") ? SINCE_7_4[job] : undefined) ??
    (job === "GNB" && !since(patch, "7.1") ? GNB_7_0 : JOB_GAUGES[job]?.gauges);
  if (level >= MAX_LEVEL) return specs;
  return specs
    ?.filter((g) => level >= (FROM_LEVEL.get(`${job} ${g.key}`) ?? 0))
    .map((g) =>
      (lower[`${job} ${g.key}`] ?? []).reduce(
        (at, [from, change]) => (level < from ? change(at) : at),
        g,
      ),
    );
}

export function playerGauges(
  window: WindowReport,
  player: number,
):
  | Readonly<{
      tracks: readonly GaugeTrack[];
      // Message key (gaugeMissing.<key>) of why gauges are left out; level is the synced level, from the
      // game version the rules start at.
      missing:
        | Readonly<{ key: string; level?: number; from?: Patch }>
        | undefined;
    }>
  | undefined {
  const row = window.rows.find((r) => r.player === player);
  const job = row && JOB_GAUGES[row.abbreviation];
  if (!row || !job || window.durationMs === undefined) return undefined;
  // PvP jobs have their own actions and gauges, which these PvE rules do not describe.
  if (pvpWindow(window)) return { tracks: [], missing: { key: "pvp" } };
  if (!jobKnown(row.abbreviation, window.patch))
    return {
      tracks: [],
      missing: { key: "version", from: checksFrom(row.abbreviation) },
    };
  if (row.level !== undefined && row.level < MIN_LEVEL)
    return {
      tracks: [],
      missing: { key: "synced", level: row.level },
    };
  const deaths = window.deaths
    .filter((d) => d.player === player)
    .map((d) => d.offsetMs);
  return {
    tracks: simulateGauges(
      gaugeSpecs(row.abbreviation, window.patch, row.level) ?? [],
      row.skills,
      row.effects,
      deaths,
      window.durationMs,
      row.abbreviation === "RPR"
        ? designSoulGains(row.statusEvents, window.enemyDeaths)
        : [],
    ),
    missing: job.missing === undefined ? undefined : { key: job.missing },
  };
}
