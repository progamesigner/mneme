import { expect, test } from "vitest";
import { ctx, effect, ruleOf, skills } from "./test-fixtures";
import { checkWindows, type WindowContext, type WindowRule } from "./windows";

// Jobs without level-100 pulls in the verified logs: one correct, one wrong and one should-not-warn case each.
const check = (
  rule: WindowRule,
  effects: ReturnType<typeof effect>[],
  casts: [number, number][],
  gcds: readonly number[],
  options: Partial<WindowContext> = {},
) => {
  const [res] = checkWindows({ effects, skills: skills(casts, gcds) }, [rule], {
    ...ctx(),
    ...options,
  });
  if (!res) throw new Error("no result");
  return res;
};
const cells = (res: ReturnType<typeof check>, i = 0) =>
  res.windows[i]?.groups.map((g) => `${g.actual}/${g.expected}`).join(" ");
const run = (at: number, ids: number[]) =>
  ids.map((id, i): [number, number] => [id, at + 100 + i * 2500]);

test("GNB No Mercy: Gnashing Fang is expected; Lion Heart only with Bloodfest", () => {
  const rule = ruleOf("GNB", "noMercy");
  const gcds = [16137, 16146, 16147, 16150, 25760, 16153, 36939];
  const status = [effect(1831, [[10000, 30000]])];
  const core = run(
    10000,
    [16146, 16147, 16150, 25760, 16153, 16137, 16137, 16137],
  );
  const ogcds: [number, number][] = [
    [16165, 11000],
    [16159, 13500],
  ];
  const full = check(rule, status, [...core, ...ogcds], gcds);
  expect(cells(full)).toBe("1/1 1/1 1/1 1/1 1/1 1/1 1/1 0/0");
  expect(full.missedGcds + full.missedActions).toBe(0);
  const noFang = core.filter(([id]) => id !== 16146);
  expect(check(rule, status, [...noFang, ...ogcds], gcds).missedActions).toBe(
    1,
  );
  const bloodfest = check(
    rule,
    status,
    [...core, ...ogcds, [16164, 10500]],
    gcds,
  );
  expect(bloodfest.windows[0]?.groups[7]).toEqual({ actual: 0, expected: 1 });
});

test("DRK Delirium: the combo passes, Impalement replaces steps, a lost stack is missed", () => {
  const rule = ruleOf("DRK", "delirium");
  const gcds = [36928, 36929, 36930, 36931];
  const status = [effect(3836, [[10000, 17600]])];
  expect(
    check(rule, status, run(10000, [36928, 36929, 36930]), gcds).missedActions,
  ).toBe(0);
  const aoe = check(rule, status, run(10000, [36931, 36931, 36931]), gcds);
  expect(cells(aoe)).toBe("0/0 0/0 0/0 3/3");
  expect(aoe.missedActions).toBe(0);
  const short = check(rule, status, run(10000, [36928, 36929]), gcds);
  expect(short.missedActions).toBe(1);
});

test("DRK Blood Weapon wants three GCDs; a death inside is not counted", () => {
  const rule = ruleOf("DRK", "bloodWeapon");
  const status = [effect(742, [[10000, 17600]])];
  expect(
    check(rule, status, run(10000, [3617, 3623, 3632]), [3617, 3623, 3632])
      .missedGcds,
  ).toBe(0);
  expect(check(rule, status, run(10000, [3617]), [3617]).missedGcds).toBe(2);
  const dead = check(rule, status, run(10000, [3617]), [3617], {
    dead: [[13000, 40000]],
  });
  expect(dead.windows[0]?.state).toBe("dead");
  expect(dead.missedGcds).toBe(0);
});

test("MNK Riddle of Fire: Six-sided Star counts twice; a meditation is wrong unless in downtime", () => {
  const rule = ruleOf("MNK", "riddleOfFire");
  const status = [effect(1181, [[10000, 30000]])];
  const gcds = [53, 74, 16476, 36940];
  const ten = [53, 74, 53, 74, 53, 74, 53, 74, 16476].map(
    (id, i): [number, number] => [id, 10100 + i * 2000],
  );
  const res = check(rule, status, ten, gcds, { gcdMs: 2000 });
  expect(res.windows[0]?.gcds).toEqual({ actual: 9, expected: 9 });
  const med = check(
    rule,
    status,
    [...ten.slice(0, 8), [36940, 30000 - 100]],
    gcds,
    { gcdMs: 2000 },
  );
  expect(med.windows[0]?.wrong).toBe(1);
  const down = check(rule, status, [...ten.slice(0, 8), [36940, 29000]], gcds, {
    gcdMs: 2000,
    downtime: [[28000, 30000]],
  });
  expect(down.windows[0]?.wrong).toBe(0);
});

test("MNK Brotherhood expects ten GCDs and fewer with downtime", () => {
  const rule = ruleOf("MNK", "brotherhood");
  const status = [effect(1185, [[10000, 30000]])];
  const ten = Array.from({ length: 10 }, (_, i): [number, number] => [
    53,
    10100 + i * 1900,
  ]);
  expect(check(rule, status, ten, [53], { gcdMs: 1900 }).missedGcds).toBe(0);
  expect(
    check(rule, status, ten.slice(0, 7), [53], { gcdMs: 1900 }).missedGcds,
  ).toBe(3);
  expect(
    check(rule, status, ten.slice(0, 7), [53], {
      gcdMs: 1900,
      downtime: [[23500, 30000]],
    }).missedGcds,
  ).toBe(0);
});

test("NIN Kunai's Bane: mudras are not GCDs, the opener needs one Raiton, Armor Crush is wrong later", () => {
  const rule = ruleOf("NIN", "kunaisBane");
  const gcds = [2240, 2242, 3563, 2267, 16492, 2259, 2261];
  const casts = (at: number): [number, number][] => [
    [36958, at],
    ...run(at, [2267, 16492, 2240, 2242, 2240, 2242, 2240]),
    [2259, at + 500],
    [2261, at + 1000],
    [3566, at + 1200],
  ];
  const opener = check(
    rule,
    [],
    casts(8000)
      .filter(([id, t]) => !(id === 2267 && t > 8000 + 50))
      .concat([[2267, 8100]]),
    gcds,
  );
  expect(cells(opener)).toBe("1/1 1/1 1/1 0/0 0/1");
  const later = check(rule, [], [...casts(70000), [3563, 70000 + 14000]], gcds);
  expect(later.windows[0]?.groups[1]).toEqual({ actual: 1, expected: 2 });
  expect(later.windows[0]?.wrong).toBe(1);
});

test("NIN Kunai's Bane: the window opens at the cast and lasts until the debuff, which lands later, ends", () => {
  const rule = ruleOf("NIN", "kunaisBane");
  const res = check(
    rule,
    [],
    [
      [36958, 70000],
      [2267, 85600],
      [2267, 86300],
    ],
    [2267],
  );
  expect(res.windows).toHaveLength(1);
  expect(res.windows[0]).toMatchObject({ fromMs: 70000, toMs: 86250 });
  expect(res.windows[0]?.groups[1]).toEqual({ actual: 1, expected: 2 });
});

test("PCT Starry Muse: subtractive spells pass, an additive spell is wrong", () => {
  const rule = ruleOf("PCT", "starryMuse");
  const status = [effect(3685, [[10000, 30000]])];
  expect(
    check(rule, status, run(10000, [34653, 34654, 34655]), [34653]).windows[0]
      ?.wrong,
  ).toBe(0);
  expect(
    check(rule, status, run(10000, [34653, 34650]), [34653, 34650]).wrongGcds,
  ).toBe(1);
});

test("SMN Searing Light expects Searing Flash; a window cut by the pull's end is not counted", () => {
  const rule = ruleOf("SMN", "searingLight");
  const status = [effect(2703, [[10000, 30000]])];
  expect(check(rule, status, [[36991, 12000]], []).missedActions).toBe(0);
  expect(check(rule, status, [], []).missedActions).toBe(1);
  const cut = check(rule, [effect(2703, [[10000, 20000]])], [], [], {
    durationMs: 20000,
  });
  expect(cut.windows[0]?.state).toBe("cut");
});

test("VPR Reawaken: four generations, four legacies and Ouroboros; Serpent's Ire opener expects one Reawaken", () => {
  const rule = ruleOf("VPR", "reawaken");
  const gcds = [34626, 34627, 34628, 34629, 34630, 34631];
  const status = [effect(3670, [[10000, 22500]])];
  const full: [number, number][] = [
    ...run(10000, [34627, 34628, 34629, 34630, 34631]),
    ...[34640, 34641, 34642, 34643].map((id, i): [number, number] => [
      id,
      11000 + i * 2500,
    ]),
  ];
  expect(check(rule, status, full, gcds).missedActions).toBe(0);
  expect(check(rule, status, full.slice(0, 4), gcds).missedActions).toBe(5);
  const ire = ruleOf("VPR", "serpentsIre");
  const one = check(
    ire,
    [],
    [
      [34647, 5000],
      [34626, 9000],
      [34631, 22000],
    ],
    gcds,
  );
  expect(cells(one)).toBe("1/1 1/1");
  const later = check(
    ire,
    [],
    [
      [34647, 65000],
      [34626, 69000],
      [34631, 82000],
    ],
    gcds,
  );
  expect(cells(later)).toBe("1/2 1/2");
});

test("AST Divination: Lord of Crowns, Oracle and Combust III; casts before the window do not count", () => {
  const rule = ruleOf("AST", "divination");
  const gcds = [25871, 16554];
  const status = [effect(1878, [[10000, 30000]])];
  const casts: [number, number][] = [
    ...run(10000, [16554, 25871, 25871, 25871, 25871, 25871, 25871, 25871]),
    [7444, 11000],
    [37029, 13500],
  ];
  expect(
    check(rule, status, casts, gcds).missedGcds +
      check(rule, status, casts, gcds).missedActions,
  ).toBe(0);
  const early = casts.map(([id, at]): [number, number] => [
    id,
    id === 7444 ? 9000 : at,
  ]);
  expect(check(rule, status, early, gcds).missedActions).toBe(1);
});

test("DNC Technical Finish: opens at the finish, dance steps are not GCDs, a basic GCD is wrong", () => {
  const rule = ruleOf("DNC", "technicalFinish");
  const gcds = [36985, 36984, 25792, 25790, 36983, 16005, 15989, 16000, 16196];
  const finishers = [36985, 36984, 25792, 25790, 16005, 16005, 16005, 16005];
  const casts: [number, number][] = [
    [16196, 10000],
    [16000, 9000],
    ...run(10000, finishers).map(([id, at]): [number, number] => [
      id,
      at + 500,
    ]),
    [25791, 11000],
  ];
  const res = check(rule, [], casts, gcds);
  expect(res.windows[0]?.fromMs).toBe(10000);
  expect(res.missedGcds + res.missedActions + res.wrongGcds).toBe(0);
  // Three Saber Dances and no basic GCD: one short is fine.
  const three = check(
    rule,
    [],
    casts.filter(([, at]) => at !== 10100 + 500 + 7 * 2500),
    gcds,
  );
  expect(three.windows[0]?.groups[4]).toEqual({ actual: 3, expected: 3 });
  const basic = check(
    rule,
    [],
    [
      ...casts.filter(([, at]) => at !== 10100 + 500 + 7 * 2500),
      [15989, 28000],
    ],
    gcds,
  );
  expect(basic.windows[0]?.groups[4]).toEqual({ actual: 3, expected: 4 });
  expect(basic.wrongGcds).toBe(1);
});

test("BRD burst: only where all three buffs overlap; Barrage counts when spent after Refulgent Arrow", () => {
  const rule = ruleOf("BRD", "burst");
  const gcds = [7409, 3560, 16496, 25784, 36977, 36976, 16495];
  const effects = [
    effect(125, [[70000, 90000]]),
    effect(141, [[70600, 90600]]),
    effect(2964, [[70600, 90600]]),
    effect(128, [[71000, 73300]]),
  ];
  const casts: [number, number][] = [
    ...run(70600, [7409, 3560, 16496, 25784, 36977, 36976, 16495]),
    [107, 71000],
    [3558, 71500],
    [3562, 74000],
    [36975, 76000],
    [36975, 78500],
    [36975, 81000],
  ];
  const res = check(rule, effects, casts, gcds);
  expect(res.windows.map((w) => [w.fromMs, w.toMs])).toEqual([[70600, 90000]]);
  expect(res.missedGcds + res.missedActions).toBe(0);
  const spentEarly = check(
    rule,
    [...effects.slice(0, 3), effect(128, [[70000, 70500]])],
    casts,
    gcds,
  );
  expect(spentEarly.windows[0]?.groups[0]).toEqual({ actual: 0, expected: 1 });
  // In the opener Apex and Blast Arrow are not expected yet.
  const opener = check(
    rule,
    effects.map((e) => ({
      ...e,
      spans: e.spans.map(([a, b]): [number, number] => [a - 65000, b - 65000]),
    })),
    casts
      .map(([id, at]): [number, number] => [id, at - 65000])
      .filter(([id]) => id !== 16496 && id !== 25784),
    gcds,
  );
  expect(opener.missedActions).toBe(0);
});

test("BRD burst: Iron Jaws is expected once per enemy hit in the window", () => {
  const rule = ruleOf("BRD", "burst");
  const gcds = [7409, 3560, 16496, 25784, 36977, 36976, 16495];
  const effects = [
    effect(125, [[70000, 90000]]),
    effect(141, [[70600, 90600]]),
    effect(2964, [[70600, 90600]]),
  ];
  const rows = skills(run(70600, gcds), gcds).map((r) =>
    r.actionId === 16495 ? { ...r, enemies: [["40000001", "40000002"]] } : r,
  );
  const [res] = checkWindows({ effects, skills: rows }, [rule], ctx());
  expect(res?.windows[0]?.groups[1]).toEqual({ actual: 1, expected: 2 });
});
