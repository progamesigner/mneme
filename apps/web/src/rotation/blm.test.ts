import { expect, test } from "vitest";
import type { OwnStatus, SkillRow } from "../report";
import { blmCycles, blmTriplecast } from "./blm";

const F3 = 152;
const F4 = 3577;
const DESPAIR = 16505;
const FLARE_STAR = 36989;
const B3 = 154;
const B4 = 3576;
const PARADOX = 25797;
const FLARE = 162;
const HIGH_THUNDER = 36986;
const TRANSPOSE = 149;
const MANAFONT = 158;
const TRIPLECAST = 7421;
const SWIFTCAST = 7561;
const OGCD = new Set([TRANSPOSE, MANAFONT, TRIPLECAST, SWIFTCAST]);

// Casts as [actionId, ms, mp]; every cast hits.
const rows = (casts: [number, number, number?][]): SkillRow[] => {
  const by = new Map<number, [number, number][]>();
  for (const [id, at, mp = 10000] of casts)
    by.set(id, [...(by.get(id) ?? []), [at, mp]]);
  return [...by].map(([actionId, list]) =>
    Object.freeze({
      actionId,
      name: String(actionId),
      pet: false,
      casts: list.length,
      damage: 0,
      heal: 0,
      times: list.map(([at]) => at),
      starts: list.map(([at]) => at),
      castMs: list.map(() => 0),
      combo: list.map(() => false),
      hit: list.map(() => true),
      mp: list.map(([, mp]) => mp),
      enemies: list.map(() => []),
      kind: OGCD.has(actionId) ? ("ogcd" as const) : ("gcd" as const),
      recastMs: undefined,
      charges: undefined,
      gcdMs: undefined,
      group: undefined,
      levelCap: true,
    }),
  );
};
const firestarter = (add: number, remove: number): OwnStatus[] =>
  (["add", "remove"] as const).map((kind, i) => ({
    kind,
    effectId: 165,
    self: true,
    targetId: "10000001",
    at: i === 0 ? add : remove,
    durationMs: 30000,
    count: 0,
  }));
// A fire phase from 10000 MP with five Fire IV, then the ice phase that starts the next cycle.
const fire = (t: number, despair: boolean): [number, number, number?][] => [
  [F3, t, 10000],
  [HIGH_THUNDER, t + 2500, 8000],
  [F4, t + 5000, 8000],
  [F4, t + 7500, 6400],
  [F4, t + 10000, 4800],
  [F4, t + 12500, 3200],
  [F4, t + 15000, 1600],
  ...(despair
    ? ([[DESPAIR, t + 17500, 800]] as [number, number, number][])
    : []),
];
const ice = (t: number): [number, number, number?][] => [
  [B3, t, 0],
  [B4, t + 2500, 5000],
  [PARADOX, t + 5000, 10000],
];

test("a fire phase expects Fire IV from its MP and a Despair; the last cycle is final", () => {
  const cycles = blmCycles(
    rows([
      ...fire(0, true),
      ...ice(20000),
      ...fire(27500, false),
      ...ice(47500),
    ]),
    [],
    [],
    [],
    60000,
  );
  expect(cycles.map((c) => [c.start, c.end, c.error])).toEqual([
    [0, 20000, "none"],
    [20000, 47500, "missingFlareStar"],
    [47500, 60000, "short"],
  ]);
  expect(cycles[0]?.fire4).toEqual({ actual: 5, expected: 5 });
  expect(cycles[0]?.despair).toEqual({ actual: 1, expected: 1 });
  expect(cycles[0]?.flareStar).toEqual({ actual: 0, expected: 0 });
  // Full MP and three Umbral Hearts: three cheap Fire IV, then 7600 / 1600 = 4, less one for Paradox.
  expect(cycles[1]?.fire4).toEqual({ actual: 5, expected: 6 });
  expect(cycles[1]?.despair).toEqual({ actual: 0, expected: 1 });
  expect(cycles[1]?.flareStar).toEqual({ actual: 0, expected: 1 });
  expect(cycles[2]?.fire4.expected).toBeUndefined();
});

test("Fire IV before Astral Fire III is lukewarm, and Transpose from Umbral Ice does not restart", () => {
  const cycles = blmCycles(
    rows([
      [B3, 0, 10000],
      [B4, 2500, 10000],
      [TRANSPOSE, 5000, 10000],
      [F4, 5500, 10000],
      [F3, 8000, 9200],
      [DESPAIR, 10500, 800],
      [B3, 13000, 0],
      [B4, 15500, 0],
      [PARADOX, 18000, 0],
      [F3, 20500, 10000],
    ]),
    [],
    [],
    [],
    30000,
  );
  expect(cycles[0]?.start).toBe(0);
  expect(cycles[0]?.error).toBe("lukewarmF4");
  expect(cycles[1]?.start).toBe(13000);
});

test("a death marks its cycle", () => {
  const cycles = blmCycles(
    rows([
      ...fire(0, true),
      ...ice(20000),
      [F3, 27500, 10000],
      [F4, 30000, 10000],
    ]),
    [],
    [31000],
    [],
    60000,
  );
  expect(cycles.map((c) => c.error)).toEqual(["none", "died"]);
});

test("Fire III on Firestarter keeps an Umbral Heart, so a later Flare still leaves room for Despair", () => {
  const casts: [number, number, number?][] = [
    [B3, 0, 0],
    [B4, 2500, 10000],
    [F3, 5000, 10000],
    [F4, 7500, 10000],
    [F4, 10000, 9200],
    [F3, 12500, 8400],
    [FLARE, 15000, 8400],
    ...ice(17500),
    ...ice(35000),
  ];
  const despair = (statuses: OwnStatus[]) =>
    blmCycles(rows(casts), statuses, [], [], 50000)[0]?.despair;
  expect(despair(firestarter(12000, 13000))).toEqual({
    actual: 0,
    expected: 1,
  });
  expect(despair([])).toEqual({ actual: 0, expected: undefined });
});

test("a cycle cut by downtime is not asked for Fire IV or Flare Star", () => {
  const cycles = blmCycles(
    rows([...fire(0, false), ...ice(20000), ...fire(27500, true)]),
    [],
    [],
    [[19000, 21000]],
    60000,
  );
  expect(cycles[0]?.error).toBe("missingDespair");
  expect(cycles[0]?.fire4.expected).toBeUndefined();
  expect(cycles[0]?.flareStar.expected).toBeUndefined();
  expect(cycles[0]?.despair).toEqual({ actual: 0, expected: 1 });
});

test("no cast leaves one short final cycle", () => {
  expect(blmCycles([], [], [], [], 1000)).toEqual([
    expect.objectContaining({
      start: 0,
      end: 1000,
      error: "short",
      actions: 0,
    }),
  ]);
});

test("Flare Star is expected per six Fire IV with Manafont", () => {
  const casts: [number, number, number?][] = [
    ...fire(0, false),
    [DESPAIR, 17500, 800],
    [MANAFONT, 18000, 0],
    [F4, 20000, 10000],
    [F4, 22500, 8400],
    [F4, 25000, 6800],
    [FLARE_STAR, 27500, 5200],
    [DESPAIR, 30000, 5200],
    ...ice(32500),
    ...ice(50000),
  ];
  const [first] = blmCycles(rows(casts), [], [], [], 70000);
  // 5 from MP, 6 more with Manafont, 11 rounded up to 12; 2 Flare Stars.
  expect(first?.fire4).toEqual({ actual: 8, expected: 12 });
  expect(first?.flareStar).toEqual({ actual: 1, expected: 2 });
  expect(first?.error).toBe("missingFlareStar");
});

test("a window opening on Fire IV starts in Astral Fire III: the precast Fire III lands before ACT's combat line", () => {
  const cycles = blmCycles(
    rows([
      [HIGH_THUNDER, 500, 8000],
      [F4, 2500, 8000],
      [F4, 5000, 6400],
      [F4, 7500, 4800],
      [F4, 10000, 3200],
      [F4, 12500, 1600],
      [DESPAIR, 15000, 800],
      ...ice(17500),
      ...ice(35000),
    ]),
    [],
    [],
    [],
    50000,
  );
  expect(cycles[0]?.error).toBe("none");
  expect(cycles[0]?.fire4).toEqual({ actual: 5, expected: 5 });
});

const own = (effectId: number, spans: [number, number][]): OwnStatus[] =>
  spans.flatMap(([add, remove]) =>
    (["add", "remove"] as const).map((kind) => ({
      kind,
      effectId,
      self: true,
      targetId: "10000001",
      at: kind === "add" ? add : remove,
      durationMs: 15000,
      count: 0,
    })),
  );

test("a Triplecast window lists the cast-time GCDs it covered and rates its Blizzard III by Astral Fire", () => {
  const casts: [number, number, number?][] = [
    ...fire(0, true),
    [TRIPLECAST, 19000],
    [B3, 20000],
    [B4, 22500],
    [PARADOX, 25000],
    [F3, 27500],
    [B3, 40000],
    [TRIPLECAST, 60000],
    [B3, 61000],
    [B4, 63500],
    [F3, 66000],
  ];
  const { windows, overwritten } = blmTriplecast(
    rows(casts),
    own(1211, [
      [19000, 27500],
      [60000, 66000],
    ]),
    [],
    70000,
  );
  // Paradox has no cast time in the data; the cast at the removal's ms still counts.
  expect(windows).toEqual([
    { start: 19000, end: 27500, actions: [B3, B4, F3], blizzard3: "loss" },
    { start: 60000, end: 66000, actions: [B3, B4, F3], blizzard3: "gain" },
  ]);
  expect(overwritten).toBe(0);
});

test("Triplecast skips Firestarter Fire III and casts under Swiftcast; a second Triplecast while up overwrites", () => {
  const { windows, overwritten } = blmTriplecast(
    rows([
      [TRIPLECAST, 1000],
      [SWIFTCAST, 1500],
      [F4, 2000],
      [F3, 4500],
      [DESPAIR, 7000],
      [TRIPLECAST, 8000],
      [F4, 9000],
    ]),
    [
      ...own(1211, [[1000, 20000]]),
      ...own(167, [[1500, 2000]]),
      ...firestarter(3000, 4500),
    ],
    [],
    30000,
  );
  expect(windows).toEqual([
    { start: 1000, end: 20000, actions: [F4], blizzard3: undefined },
  ]);
  expect(overwritten).toBe(1);
});

test("a Triplecast window still open at the pull end closes there", () => {
  const { windows } = blmTriplecast(
    rows([
      [TRIPLECAST, 1000],
      [F4, 2000],
    ]),
    own(1211, [[1000, 99999]]).slice(0, 1),
    [],
    5000,
  );
  expect(windows).toEqual([
    { start: 1000, end: 5000, actions: [F4], blizzard3: undefined },
  ]);
});
