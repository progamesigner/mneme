import { expect, test } from "vitest";
import { ctx, effect, ruleOf, skills } from "./test-fixtures";
import { checkWindows, type WindowContext, type WindowRule } from "./windows";

// One rule over statuses and casts; GCD ids are listed so the kind matches the action table.
const check = (
  rule: WindowRule,
  effects: ReturnType<typeof effect>[],
  casts: [number, number][],
  gcds: readonly number[],
  options: Partial<WindowContext> & { pet?: readonly number[] } = {},
) => {
  const { pet, ...rest } = options;
  const [res] = checkWindows(
    { effects, skills: skills(casts, gcds, pet) },
    [rule],
    { ...ctx(), ...rest },
  );
  if (!res) throw new Error("no result");
  return res;
};
const cells = (res: ReturnType<typeof check>, i = 0) =>
  res.windows[i]?.groups.map((g) => `${g.actual}/${g.expected}`).join(" ");
// Eight GCDs 2.5 s apart from at, the first ones taken from first.
const gcdRun = (at: number, first: number[], filler: number, n = 8) =>
  Array.from({ length: n }, (_, i): [number, number] => [
    first[i] ?? filler,
    at + 100 + i * 2500,
  ]);

// DRG: True Thrust 75 as filler; the burst set is High Jump, Mirage Dive, Dragonfire Dive, Rise of the
// Dragon, Geirskogul, Nastrond, Stardiver, Starcross.
const DRG_GCDS = [75];
const burst = (at: number): [number, number][] => [
  [16478, at + 1000],
  [7399, at + 3500],
  [96, at + 6000],
  [36953, at + 8500],
  [3555, at + 1500],
  [7400, at + 4000],
  [16480, at + 11000],
  [36956, at + 13500],
];

test("Battle Litany: a full window misses nothing, Geirskogul before the buff lands is a miss", () => {
  const rule = ruleOf("DRG", "battleLitany");
  const status = [effect(786, [[10000, 30000]])];
  const full = check(
    rule,
    status,
    [...gcdRun(10000, [], 75), ...burst(10000)],
    DRG_GCDS,
  );
  expect(full.missedGcds + full.missedActions).toBe(0);
  const early = check(
    rule,
    status,
    [
      ...gcdRun(10000, [], 75),
      ...burst(10000).map(([id, at]): [number, number] => [
        id,
        id === 3555 ? 9400 : at,
      ]),
    ],
    DRG_GCDS,
  );
  expect(early.missedActions).toBe(1);
  expect(early.windows[0]?.groups[4]).toEqual({ actual: 0, expected: 1 });
});

test("Lance Charge expects Dragonfire Dive only when it is back or the last window skipped it", () => {
  const rule = ruleOf("DRG", "lanceCharge");
  const status = [
    effect(1864, [
      [10000, 30000],
      [70000, 90000],
    ]),
  ];
  const second = burst(70000).filter(([id]) => id !== 96 && id !== 36953);
  const casts = [
    ...gcdRun(10000, [], 75),
    ...burst(10000),
    ...gcdRun(70000, [], 75),
    ...second,
  ];
  // Used at 16 s, back at 136 s: not expected in the 70 s window.
  const res = check(rule, status, casts, DRG_GCDS);
  expect(cells(res, 1)).toBe("1/1 1/1 0/0 0/0 1/1 1/1 1/1 1/1");
  expect(res.missedActions).toBe(0);
  // Skipped in the first window: expected (and missed) in the second.
  const skipped = casts.filter(
    ([id, at]) => !((id === 96 || id === 36953) && at < 30000),
  );
  const miss = check(rule, status, skipped, DRG_GCDS);
  expect(cells(miss, 1)).toBe("1/1 1/1 0/1 0/1 1/1 1/1 1/1 1/1");
});

test("Life of the Dragon opens at Geirskogul for 20 s and leaves out a cast at its end", () => {
  const rule = ruleOf("DRG", "lifeOfTheDragon");
  const casts: [number, number][] = [
    ...gcdRun(10000, [], 75),
    ...burst(10000).map(([id, at]): [number, number] => [
      id,
      id === 3555 ? 10000 : at,
    ]),
  ];
  const res = check(rule, [], [...casts, [7400, 30000]], DRG_GCDS);
  expect(res.windows.map((w) => [w.fromMs, w.toMs])).toEqual([[10000, 30000]]);
  expect(res.missedGcds + res.missedActions).toBe(0);
  expect(res.windows[0]?.groups[5]).toEqual({ actual: 1, expected: 1 });
});

// RPR: Cross Reaping 24396, Lemure's Slice 24399, Sacrificium 36969, Plentiful Harvest 24385, Communio 24398.
const RPR_GCDS = [24396, 24395, 24397, 24385, 24398];
const enshroudBurst = (at: number): [number, number][] => [
  [24396, at + 100],
  [24395, at + 1600],
  [24399, at + 2000],
  [24396, at + 3100],
  [24395, at + 4600],
  [24399, at + 5000],
  [36969, at + 5500],
  [24398, at + 6100],
];

test("Arcane Circle: the opener expects half a burst, a later window the whole one", () => {
  const rule = ruleOf("RPR", "arcaneCircle");
  const casts = (at: number) => [
    ...enshroudBurst(at),
    [24385, at + 9000] as [number, number],
  ];
  const opener = check(
    rule,
    [effect(2599, [[5000, 25000]])],
    casts(5000),
    RPR_GCDS,
  );
  expect(cells(opener)).toBe("4/4 2/2 1/1 1/1 1/1");
  expect(opener.missedActions).toBe(0);
  const later = check(
    rule,
    [effect(2599, [[65000, 85000]])],
    casts(65000),
    RPR_GCDS,
  );
  expect(cells(later)).toBe("4/7 2/4 1/2 1/1 1/2");
  expect(later.missedActions).toBe(7);
});

test("Enshroud counts a Communio on the buff's last ms and flags a missing Sacrificium", () => {
  const rule = ruleOf("RPR", "enshroud");
  const end = 16100;
  const full = check(
    rule,
    [effect(2593, [[10000, end]])],
    enshroudBurst(10000),
    RPR_GCDS,
  );
  expect(cells(full)).toBe("4/4 2/2 1/1 1/1");
  const noSac = check(
    rule,
    [effect(2593, [[10000, end]])],
    enshroudBurst(10000).filter(([id]) => id !== 36969),
    RPR_GCDS,
  );
  expect(noSac.missedActions).toBe(1);
});

test("Meikyo Shisui: three sen GCDs pass, a combo starter is wrong and short", () => {
  const rule = ruleOf("SAM", "meikyoShisui");
  const gcds = [7477, 7481, 7482, 7480];
  const status = [effect(1233, [[10000, 17500]])];
  const good = check(
    rule,
    status,
    [
      [7481, 10100],
      [7482, 12600],
      [7480, 15100],
    ],
    gcds,
  );
  expect(good.windows[0]).toMatchObject({
    gcds: { actual: 3, expected: 3 },
    wrong: 0,
  });
  const bad = check(
    rule,
    status,
    [
      [7481, 10100],
      [7477, 12600],
      [7480, 15100],
    ],
    gcds,
  );
  expect(bad.windows[0]).toMatchObject({
    gcds: { actual: 2, expected: 3 },
    wrong: 1,
  });
  expect(bad.wrongGcds).toBe(1);
  // Cut by the pull's end: listed, not counted.
  const cut = check(
    rule,
    [effect(1233, [[10000, 12000]])],
    [[7481, 10100]],
    gcds,
    { durationMs: 12000 },
  );
  expect(cut.windows[0]?.state).toBe("cut");
  expect(cut.missedGcds + cut.wrongGcds).toBe(0);
});

test("Zoe is spent by a GCD heal; a damage GCD does not count", () => {
  const rule = ruleOf("SGE", "zoe");
  const gcds = [24284, 24312];
  const status = [effect(2611, [[10000, 12600]])];
  expect(check(rule, status, [[24284, 12600]], gcds).missedGcds).toBe(0);
  expect(
    check(rule, [effect(2611, [[10000, 40000]])], [[24312, 12600]], gcds)
      .missedGcds,
  ).toBe(1);
});

test("Manafication: six enchanted or finisher GCDs pass; Verraise is not one", () => {
  const rule = ruleOf("RDM", "manafication");
  const gcds = [45960, 45961, 45962, 7525, 16530, 25858, 7523];
  const status = [effect(1971, [[10000, 25000]])];
  const six: [number, number][] = [45960, 45961, 45962, 7525, 16530, 25858].map(
    (id, i) => [id, 10100 + i * 2200],
  );
  expect(check(rule, status, six, gcds).windows[0]).toMatchObject({
    gcds: { actual: 6, expected: 6 },
    wrong: 0,
  });
  const raise = six.map(([id, at]): [number, number] => [
    id === 7525 ? 7523 : id,
    at,
  ]);
  expect(check(rule, status, raise, gcds).windows[0]).toMatchObject({
    gcds: { actual: 5, expected: 6 },
    wrong: 1,
  });
});

test("Tinctures: WHM expects Dia twice in the opener, once later", () => {
  const rule = ruleOf("WHM", "tincture");
  const casts = (at: number): [number, number][] => [
    [3571, at + 500],
    [16532, at + 100],
    [37009, at + 2600],
    [37009, at + 5100],
    [37009, at + 7600],
  ];
  expect(
    cells(
      check(rule, [effect(49, [[5000, 35000]])], casts(5000), [16532, 37009]),
    ),
  ).toBe("1/1 1/2 3/3");
  expect(
    check(rule, [effect(49, [[65000, 95000]])], casts(65000), [16532, 37009])
      .missedActions,
  ).toBe(0);
});

test("Tinctures: MCH counts Reassemble spent after the first GCD and the Queen's Crowned Collider", () => {
  const rule = ruleOf("MCH", "tincture");
  const gcds = [36978, 36982, 16500];
  const casts: [number, number][] = [
    [2878, 61000],
    [16500, 60200],
    [36982, 62700],
    [25787, 70000],
    ...Array.from({ length: 10 }, (_, i): [number, number] => [
      36978,
      65200 + i * 1500,
    ]),
  ];
  const reassembled = (end: number) => effect(851, [[end - 1000, end]]);
  const res = check(
    rule,
    [effect(49, [[60000, 90000]]), reassembled(62700)],
    casts,
    gcds,
    { pet: [25787] },
  );
  expect(cells(res)).toBe("1/1 1/1 1/1 1/1 10/10");
  // Reassemble spent before the potion's first GCD, and no Queen: both missed.
  const early = check(
    rule,
    [effect(49, [[60000, 90000]]), reassembled(59000)],
    casts.filter(([id]) => id !== 25787),
    gcds,
    {
      pet: [25787],
    },
  );
  expect(cells(early)).toBe("1/1 0/1 0/1 1/1 10/10");
});

test("Tinctures: WAR expects twelve GCDs; downtime lowers it", () => {
  const rule = ruleOf("WAR", "tincture");
  const status = [effect(49, [[10000, 40000]])];
  const twelve = gcdRun(10000, [], 31, 12);
  expect(check(rule, status, twelve, [31]).windows[0]?.gcds).toEqual({
    actual: 12,
    expected: 12,
  });
  const down = check(rule, status, twelve.slice(0, 8), [31], {
    downtime: [[30000, 40000]],
  });
  expect(down.windows[0]?.gcds).toEqual({ actual: 8, expected: 8 });
});
