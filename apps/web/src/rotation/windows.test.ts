import { expect, test } from "vitest";
import { ctx, effect, ruleOf, skills } from "./test-fixtures";
import { checkWindows } from "./windows";

const FOF = ruleOf("PLD", "fightOrFlight");
const REQ = ruleOf("PLD", "requiescat");
// PLD GCDs used below: Fast Blade 9, Riot Blade 15, Royal Authority 3539, Atonement 16460, Supplication 36918,
// Sepulchre 36919, Holy Spirit 7384, Goring Blade 3538, Confiteor 16459, Blades 25748-25750, Clemency 3541.
const GCDS = [
  9, 15, 3539, 16460, 36918, 36919, 7384, 3538, 16459, 25748, 25749, 25750,
  3541,
];
// An ideal 20 s Fight or Flight from 10 s: 8 GCDs with every expected action and all four oGCDs.
const ideal: [number, number][] = [
  [3538, 10100],
  [16459, 12600],
  [25748, 15100],
  [25749, 17600],
  [25750, 20100],
  [16460, 22600],
  [36918, 25100],
  [36919, 27600],
  [36922, 11000],
  [25747, 13000],
  [23, 13500],
  [16461, 16000],
];

test("a full Fight or Flight window misses nothing", () => {
  const [res] = checkWindows(
    { effects: [effect(76, [[10000, 30000]])], skills: skills(ideal, GCDS) },
    [FOF],
    ctx(),
  );
  expect(res?.windows).toEqual([
    {
      fromMs: 10000,
      toMs: 30000,
      state: "counted",
      gcds: { actual: 8, expected: 8 },
      groups: [1, 1, 1, 1, 1, 3, 1, 1, 1, 1].map((n) => ({
        actual: n,
        expected: n,
      })),
      missed: 0,
    },
  ]);
  expect(res?.missedGcds).toBe(0);
  expect(res?.missedActions).toBe(0);
});

test("a late, short Fight or Flight misses GCDs, Goring Blade and an oGCD", () => {
  // Two filler GCDs replace Goring Blade and Sepulchre, then the window ends with the 6th GCD; no Intervene.
  const casts = ideal
    .filter(([id]) => id !== 3538 && id !== 36919 && id !== 16461)
    .filter(([, at]) => at < 26000)
    .concat([
      [9, 10100],
      [3541, 23000],
    ]);
  const [res] = checkWindows(
    { effects: [effect(76, [[10000, 30000]])], skills: skills(casts, GCDS) },
    [FOF],
    ctx(),
  );
  const w = res?.windows[0];
  // Clemency is not counted; Fast Blade, Confiteor, three Blades, Atonement, Supplication = 7 of 8.
  expect(w?.gcds).toEqual({ actual: 7, expected: 8 });
  expect(w?.groups[0]).toEqual({ actual: 0, expected: 1 });
  expect(w?.groups[5]).toEqual({ actual: 2, expected: 3 });
  expect(w?.groups[9]).toEqual({ actual: 0, expected: 1 });
  expect(res?.missedGcds).toBe(1);
  expect(res?.missedActions).toBe(3);
});

test("a death, the pull's end or downtime inside a window is not reported as a miss", () => {
  const empty = skills([[9, 10100]], GCDS);
  const fof = [FOF];
  // Dead from 15 s: the window is shown but not counted.
  const dead = checkWindows(
    { effects: [effect(76, [[10000, 30000]])], skills: empty },
    fof,
    { ...ctx(), dead: [[15000, 40000]] },
  )[0];
  expect(dead?.windows[0]?.state).toBe("dead");
  expect(dead?.missedActions).toBe(0);
  // The pull ends at 18 s, before the 20 s buff could run out.
  const cut = checkWindows(
    { effects: [effect(76, [[10000, 18000]])], skills: empty },
    fof,
    ctx(18000),
  )[0];
  expect(cut?.windows[0]?.state).toBe("cut");
  expect(cut?.missedGcds).toBe(0);
  // 12 s of downtime leaves 8 s: ceil((8000 - 250) / 2500) = 4 GCDs expected, all landed.
  const down = checkWindows(
    {
      effects: [effect(76, [[10000, 30000]])],
      skills: skills(
        [
          [9, 10100],
          [15, 12600],
          [9, 27000],
          [15, 29500],
        ],
        GCDS,
      ),
    },
    fof,
    { ...ctx(), downtime: [[15000, 27000]] },
  )[0];
  expect(down?.windows[0]?.gcds).toEqual({ actual: 4, expected: 4 });
  expect(down?.missedGcds).toBe(0);
});

test("Requiescat counts its spells, ignores Holy Spirit under Divine Might and keeps the last spell", () => {
  // Requiescat 1368 from 40 s; the stacks run out with Blade of Valor at 50 s, the same ms the status ends.
  const row = {
    effects: [effect(1368, [[40000, 50000]]), effect(2673, [[30000, 41000]])],
    skills: skills(
      [
        [7384, 40500],
        [16459, 43000],
        [25748, 45500],
        [25749, 48000],
        [25750, 50000],
      ],
      GCDS,
    ),
  };
  const [res] = checkWindows(row, [REQ], ctx());
  expect(res?.windows[0]?.groups).toEqual(
    [1, 1, 1, 1].map(() => ({ actual: 1, expected: 1 })),
  );
  expect(res?.windows[0]?.gcds).toBeUndefined();
  expect(res?.missedActions).toBe(0);
  // Without Confiteor the window misses one.
  const missing = checkWindows(
    { ...row, skills: row.skills.filter((s) => s.actionId !== 16459) },
    [REQ],
    ctx(),
  )[0];
  expect(missing?.missedActions).toBe(1);
});

test("a Requiescat that downtime leaves shorter than one GCD expects one fewer of each", () => {
  // Nominal 30 s from 40 s; downtime covers 41-69 s, leaving 2 s.
  const res = checkWindows(
    {
      effects: [effect(1368, [[40000, 70000]])],
      skills: skills([[16459, 40500]], GCDS),
    },
    [REQ],
    { ...ctx(), downtime: [[41000, 69000]] },
  )[0];
  expect(res?.windows[0]?.groups.map((g) => g.expected)).toEqual([0, 0, 0, 0]);
  expect(res?.missedActions).toBe(0);
});

test("pet casts and casts outside the window do not count", () => {
  const [res] = checkWindows(
    {
      effects: [effect(76, [[10000, 30000]])],
      skills: skills(
        [
          [3538, 9000],
          [3538, 30000],
          [16459, 12000],
        ],
        GCDS,
        [16459],
      ),
    },
    [FOF],
    ctx(),
  );
  // Goring Blade at 30 s is at the window's end (strict), Confiteor here is a pet's.
  expect(res?.windows[0]?.groups.slice(0, 2)).toEqual([
    { actual: 0, expected: 1 },
    { actual: 0, expected: 1 },
  ]);
});

test("a party buff from another player of the same job opens no window", () => {
  const circle = {
    ...effect(2599, [
      [10000, 31000],
      [130000, 150000],
    ]),
    own: [[10000, 30000]] as const,
  };
  const [res] = checkWindows(
    { effects: [circle], skills: skills([[24405, 9500]], []) },
    [ruleOf("RPR", "arcaneCircle")],
    ctx(300000),
  );
  expect(res?.windows.map((w) => [w.fromMs, w.toMs])).toEqual([[10000, 30000]]);
});
