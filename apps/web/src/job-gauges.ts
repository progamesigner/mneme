// Job gauge rules per job abbreviation, from xivanalysis gauge modules (MIT, commit 9ff56fb; see third-party/xivanalysis)
// read for patch 7.3, plus own designs for Aetherflow and Astrologian cards. Ids are 7.3 action and status ids.
import {
  type GaugeSpec,
  type GaugeTrack,
  type GaugeValues,
  simulateGauges,
} from "./gauges";
import type { WindowReport } from "./report";

export type JobGauges = Readonly<{
  gauges: readonly GaugeSpec[];
  // Gauges a cast log cannot rebuild, and why; shown instead of a track.
  missing?: string;
}>;

const INNER_RELEASE = 1177;
const DELIRIUM = 3836;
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
// Enchanted Reprise; Moulinet I-III; Riposte, Zwerchhau, Redoublement (and their Manafication forms).
const MANA_COST: readonly (readonly [number[], number])[] = [
  [[16528], 5],
  [[7530, 7527, 45960], 20],
  [[37002, 37003, 7528, 45961, 7529, 45962], 15],
];
const mana = (key: "white" | "black", name: string): GaugeSpec => ({
  key,
  name,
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
        name: "忠義量譜",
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
        name: "魔猿之力",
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
        name: "盜龍之力",
        max: 1,
        rules: [
          { ids: [61], on: "cast", delta: 1 },
          { ids: [54, 36946], on: "cast", delta: -1, ifAny: true },
        ],
      },
      {
        key: "coeurl",
        name: "猛豹之力",
        max: 2,
        rules: [
          { ids: [66], on: "cast", delta: 2 },
          { ids: [56, 36947], on: "cast", delta: -1, ifAny: true },
        ],
      },
    ],
    missing:
      "鬥氣來自暴擊與團隊兄弟情誼的機率觸發，紀錄裡看不到每次增加，因此不重建。",
  },
  // Warrior: Beast Gauge.
  WAR: {
    gauges: [
      {
        key: "beast",
        name: "獸魂量譜",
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
        name: "天龍點睛",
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
    missing:
      "詩人的靈魂之聲與詩心來自 DoT 暴擊的機率觸發，紀錄裡沒有量譜變化，因此不重建。",
  },
  // White Mage: lilies every 20 s from the window start (before 7.4), stopped at three; Blood Lily.
  WHM: {
    gauges: [
      {
        key: "lily",
        name: "治療百合",
        max: 3,
        rules: [{ ids: [16534, 16531], on: "cast", delta: -1 }],
        tick: { everyMs: 20000, amount: 1, pauseAtCap: true },
      },
      {
        key: "blood-lily",
        name: "血百合",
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
        name: "通曉",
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
        name: "以太超流",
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
        name: "以太超流",
        max: 3,
        rules: [
          { ids: [166, 3587], on: "cast", delta: 3, refill: true },
          { ids: SCH_SPENDERS, on: "cast", delta: -1 },
        ],
      },
      {
        key: "faerie",
        name: "異想以太",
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
        name: "忍氣",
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
        name: "風來刃",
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
        name: "熱量",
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
        name: "電能",
        max: 100,
        rules: [
          { ids: [7413], on: "combo", delta: 10 },
          { ids: [16500, 25788, 36981], on: "hit", delta: 20 },
          { ids: [16501], on: "cast", delta: -50, all: true },
        ],
      },
    ],
  },
  // Dark Knight: Blood Gauge and Darkside.
  DRK: {
    gauges: [
      {
        key: "blood",
        name: "暗血",
        max: 100,
        rules: [
          { ids: [3632, 16468], on: "combo", delta: 20 },
          { ids: [7391, 7392], on: "cast", delta: -50, freeWith: [DELIRIUM] },
        ],
        gcdWhile: { statuses: [BLOOD_WEAPON], amount: 10 },
      },
      {
        key: "darkside",
        name: "暗黑",
        max: 60000,
        timer: true,
        rules: [{ ids: [16469, 16470], on: "cast", delta: 30000 }],
      },
    ],
  },
  // Astrologian (own design): a draw gives four cards (three plus a crown); a new draw loses what was left.
  AST: {
    gauges: [
      {
        key: "cards",
        name: "手中卡牌",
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
        name: "劍氣",
        max: 100,
        rules: [
          { ids: [7477, 36963], on: "cast", delta: 5 },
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
        name: "劍壓",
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
  RDM: { gauges: [mana("white", "白魔元"), mana("black", "黑魔元")] },
  // Gunbreaker: cartridges (Bloodfest +3 and Double Down -1 as in 7.2-7.3).
  GNB: {
    gauges: [
      {
        key: "cartridge",
        name: "晶壤",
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
    missing:
      "舞者的幻扇有一半機率觸發，伶俐則有一部分來自隊友的機率觸發，紀錄裡沒有量譜變化，因此不重建。",
  },
  // Reaper: Soul and Shroud.
  RPR: {
    gauges: [
      {
        key: "soul",
        name: "靈魂",
        max: 100,
        rules: [
          { ids: [24373, 24386, 24388, 24376], on: "cast", delta: 10 },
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
        name: "魂衣",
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
        name: "蛇膽",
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
        name: "飛蛇之魂",
        max: 3,
        rules: [
          { ids: [34620, 34623, 34647], on: "cast", delta: 1 },
          { ids: [34633], on: "cast", delta: -1 },
        ],
      },
      {
        key: "offerings",
        name: "靈力",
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
        name: "調色量譜",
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
        name: "顏料",
        max: 5,
        rules: [
          { ids: [34652, 34658, 34655, 34661, 34688], on: "hit", delta: 1 },
          { ids: [34662, 34663], on: "cast", delta: -1 },
        ],
      },
    ],
  },
};

const MAX_LEVEL = 100;

// One player's rebuilt gauges in a window; undefined for a job without a table or a window without a length.
export function playerGauges(
  window: WindowReport,
  player: number,
):
  | Readonly<{ tracks: readonly GaugeTrack[]; missing: string | undefined }>
  | undefined {
  const row = window.rows.find((r) => r.player === player);
  const job = row && JOB_GAUGES[row.abbreviation];
  if (!row || !job || window.durationMs === undefined) return undefined;
  // The rules are xivanalysis's level-100 ones; synced duties use other skills and amounts (1207 has WAR at 50).
  if (row.level !== undefined && row.level < MAX_LEVEL)
    return {
      tracks: [],
      missing: `這場同步到 ${row.level} 級；量譜規則是 100 級的（低等級的技能與增量不同），因此不推算。`,
    };
  const deaths = window.deaths
    .filter((d) => d.player === player)
    .map((d) => d.offsetMs);
  return {
    tracks: simulateGauges(
      job.gauges,
      row.skills,
      row.effects,
      deaths,
      window.durationMs,
    ),
    missing: job.missing,
  };
}
