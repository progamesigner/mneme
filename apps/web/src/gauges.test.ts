import { expect, test } from "vitest";
import { type GaugeSpec, type GaugeTrack, simulateGauges } from "./gauges";
import type { EffectUptime, SkillRow } from "./report";

// One gauge alone.
const simulateGauge = (
  spec: GaugeSpec,
  skills: readonly SkillRow[],
  effects: readonly EffectUptime[],
  deaths: readonly number[],
  durationMs: number,
): GaugeTrack =>
  simulateGauges([spec], skills, effects, deaths, durationMs)[0] as GaugeTrack;

const skill = (
  actionId: number,
  times: number[],
  {
    combo = times.map(() => true),
    hit = times.map(() => true),
    pet = false,
    kind = "gcd",
  }: { combo?: boolean[]; hit?: boolean[]; pet?: boolean; kind?: string } = {},
) => ({ actionId, times, combo, hit, pet, kind }) as unknown as SkillRow;
const status = (effectId: number, spans: [number, number][]) =>
  ({ effectId, spans }) as unknown as EffectUptime;

// A beast-gauge-like spec: Maim +10 on combo, Infuriate +50, Fell Cleave -50 (free under 1177).
const beast: GaugeSpec = {
  key: "beast",
  name: "獸魂",
  max: 100,
  rules: [
    { ids: [37], on: "combo", delta: 10 },
    { ids: [52], on: "cast", delta: 50 },
    { ids: [3549], on: "cast", delta: -50, freeWith: [1177] },
  ],
};

test("simulateGauge adds on landed combos only, caps and counts waste", () => {
  const g = simulateGauge(
    beast,
    [
      skill(37, [1000, 2000, 3000], { combo: [true, false, true] }),
      skill(52, [4000, 5000], { kind: "ogcd" }),
    ],
    [],
    [],
    10000,
  );
  // 10, (broken), 20, 70, 100 (+50 with 30 over).
  expect(g.steps).toEqual([
    [0, 0],
    [1000, 10],
    [3000, 20],
    [4000, 70],
    [5000, 100],
  ]);
  expect([g.generated, g.wasted, g.wastes]).toEqual([100, 20, [[5000, 20]]]);
});

test("simulateGauge spends, counts a shortfall and makes spends free under a status", () => {
  const g = simulateGauge(
    beast,
    [skill(52, [0], { kind: "ogcd" }), skill(3549, [1000, 2000, 3000])],
    [status(1177, [[2500, 3500]])],
    [],
    10000,
  );
  // 50, 0, then 50 more with nothing left (shortfall 50); the free one changes nothing.
  expect(g.steps.map(([, v]) => v)).toEqual([0, 50, 0]);
  expect([g.spent, g.shortfall]).toEqual([50, 50]);
});

test("simulateGauge counts pet hits, ticks, GCD hits under a status, and empties on death", () => {
  const spec: GaugeSpec = {
    key: "x",
    name: "x",
    max: 100,
    initial: 20,
    rules: [{ ids: [], on: "pet-hit", delta: 5 }],
    tick: { everyMs: 20000, amount: 10 },
    gcdWhile: { statuses: [9], amount: 10 },
  };
  const g = simulateGauge(
    spec,
    [
      skill(1, [1000], { pet: true }),
      skill(2, [2000, 3000], { hit: [true, false] }),
      skill(3, [2500], { kind: "ogcd" }),
    ],
    [status(9, [[0, 5000]])],
    [10000],
    45000,
  );
  // 20, +5 pet, +10 GCD hit (the miss and the ability add nothing), death to 0, ticks at 20 s and 40 s.
  expect(g.steps).toEqual([
    [0, 20],
    [1000, 25],
    [2000, 35],
    [10000, 0],
    [20000, 10],
    [40000, 20],
  ]);
});

test("a timer gauge extends up to its cap and records when it ran out", () => {
  const darkside: GaugeSpec = {
    key: "darkside",
    name: "暗黑",
    max: 60000,
    timer: true,
    rules: [{ ids: [16470], on: "hit", delta: 30000 }],
  };
  const g = simulateGauge(
    darkside,
    [skill(16470, [0, 10000, 20000, 100000], { kind: "ogcd" })],
    [],
    [],
    120000,
  );
  // 30 s; at 10 s 20 + 30 = 50 s; at 20 s 40 + 30 capped at 60 s (10 s over): out at 80 s, back at 100 s until 130 s.
  expect(g.steps).toEqual([
    [0, 0],
    [0, 30000],
    [10000, 50000],
    [20000, 60000],
    [100000, 30000],
  ]);
  expect(g.wasted).toBe(10000);
  expect(g.down).toEqual([[80000, 100000]]);
});

test("a paused tick stops at the cap, restarts at the next spend and counts the stopped time", () => {
  const lily: GaugeSpec = {
    key: "lily",
    name: "百合",
    max: 3,
    rules: [{ ids: [1], on: "cast", delta: -1 }],
    tick: { everyMs: 20000, amount: 1, pauseAtCap: true },
  };
  const g = simulateGauge(lily, [skill(1, [70000])], [], [], 100000);
  // Full at 60 s, stopped 10 s (half a lily), spent at 70 s, next at 90 s.
  expect(g.steps).toEqual([
    [0, 0],
    [20000, 1],
    [40000, 2],
    [60000, 3],
    [70000, 2],
    [90000, 3],
  ]);
  expect(g.wastes).toEqual([
    [60000, 0.5],
    [90000, 0.5],
  ]);
  expect(g.wasted).toBe(1);
});

test("refill loses what was left; all spends everything; onlyWith and pet-cast", () => {
  const spec: GaugeSpec = {
    key: "x",
    name: "x",
    max: 100,
    rules: [
      { ids: [1], on: "cast", delta: 3, refill: true },
      { ids: [2], on: "cast", delta: -50, all: true },
      { ids: [3], on: "cast", delta: 60, onlyWith: [9] },
      { ids: [4], on: "pet-cast", delta: 1 },
    ],
  };
  const g = simulateGauge(
    spec,
    [
      skill(1, [0, 1000]),
      skill(3, [2000, 3000]),
      skill(2, [4000, 5000]),
      skill(4, [6000], { pet: true, hit: [false] }),
    ],
    [status(9, [[2500, 3500]])],
    [],
    10000,
  );
  // 3, refill (3 lost), 3 + 60 at 3 s only, all 63 spent, then 50 short, pet cast +1.
  expect(g.steps.map(([, v]) => v)).toEqual([0, 3, 3, 63, 0, 1]);
  expect([g.wasted, g.spent, g.shortfall]).toEqual([3, 63, 50]);
});

test("simulateGauges halves a gain from the other gauge's value and ticks under a status", () => {
  const white: GaugeSpec = {
    key: "white",
    name: "白",
    max: 100,
    rules: [
      {
        ids: [1],
        on: "hit",
        delta: 7,
        halveIf: (v) => {
          const [w, b] = ["white", "black"].map((k) => v[k] ?? 0);
          return (w ?? 0) > 0 && (b ?? 0) - (w ?? 0) > 30;
        },
      },
    ],
  };
  const black: GaugeSpec = {
    key: "black",
    name: "黑",
    max: 100,
    rules: [],
    statusTick: { status: 5, everyMs: 3000, amount: 20, max: 5 },
  };
  const [w, b] = simulateGauges(
    [white, black],
    [skill(1, [100, 13000])],
    [status(5, [[0, 9000]])],
    [],
    20000,
  );
  // Black ticks at 3, 6, 9 s (the last at the removal stamp); white 7, then halved (60 - 7 > 30).
  expect(b?.steps.map(([, v]) => v)).toEqual([0, 20, 40, 60]);
  expect(w?.steps).toEqual([
    [0, 0],
    [100, 7],
    [13000, 10],
  ]);
});

test("a status consumed by the cast still counts: its span ends at the cast's stamp", () => {
  const g = simulateGauge(
    beast,
    [skill(52, [0], { kind: "ogcd" }), skill(3549, [2000])],
    [status(1177, [[1000, 2000]])],
    [],
    10000,
  );
  expect([g.spent, g.shortfall, g.steps.at(-1)]).toEqual([0, 0, [0, 50]]);
});
