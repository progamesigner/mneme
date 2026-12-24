import { expect, test } from "vitest";
import { burstCheck } from "./burst";
import type { EffectUptime, SkillRow } from "./report";

const e = (
  effectId: number,
  name: string,
  spans: [number, number][],
): EffectUptime =>
  Object.freeze({
    effectId,
    name,
    share: 0,
    party: false,
    spans: Object.freeze(spans),
  });
const row = (
  abbreviation: string,
  effects: EffectUptime[],
  level = 100,
  skills: SkillRow[] = [],
) => ({
  abbreviation,
  level,
  effects,
  skills,
});

test("burst statuses are checked per party buff window; off-window uses of short cooldowns do not count", () => {
  // DRG: Lance Charge (1864) every 60 s, its own Battle Litany (786), Divination (1878) from an AST.
  const check = burstCheck(
    row("DRG", [
      e(1864, "LC", [
        [10000, 30000],
        [70000, 90000],
        [190000, 210000],
      ]),
      e(786, "BL", [[12000, 32000]]),
      e(1878, "Div", [
        [20000, 40000],
        [130000, 150000],
      ]),
    ]),
    300000,
    [],
  );
  expect(check?.statuses).toEqual([
    // Windows for Litany leave Litany out: 20-40 and 130-150 s; Litany met only the first.
    {
      effectId: 786,
      name: "BL",
      actionId: 3557,
      fromCasts: false,
      uses: 1,
      windows: 2,
      cooling: [],
      missed: [{ fromMs: 130000, toMs: 150000, names: ["Div"] }],
    },
    // Lance Charge windows count every party buff: 12-40 and 130-150 s.
    {
      effectId: 1864,
      name: "LC",
      actionId: 85,
      fromCasts: false,
      uses: 3,
      windows: 2,
      cooling: [],
      missed: [{ fromMs: 130000, toMs: 150000, names: ["Div"] }],
    },
  ]);
  expect(check?.skipped).toBe(0);
});

test("windows while dead or near the end are skipped; never-used statuses fall back to the English name", () => {
  const check = burstCheck(
    row("GNB", [
      e(1878, "Div", [
        [10000, 30000],
        [100000, 120000],
        [295000, 300000],
      ]),
    ]),
    300000,
    [[90000, 105000]],
  );
  expect(check?.statuses).toEqual([
    {
      effectId: 1831,
      name: "No Mercy",
      actionId: 16138,
      fromCasts: false,
      uses: 0,
      windows: 1,
      cooling: [],
      missed: [{ fromMs: 10000, toMs: 30000, names: ["Div"] }],
    },
  ]);
  expect(check?.skipped).toBe(2);
});

test("potions report party buff cover and the nearest party buff; synced rows are not checked", () => {
  const check = burstCheck(
    row("WAR", [
      e(49, "Pot", [
        [0, 30000],
        [200000, 230000],
      ]),
      e(0x4a1, "BH", [[20000, 40000]]),
    ]),
    300000,
    [],
  );
  expect(check?.statuses).toEqual([]);
  expect(check?.potions).toEqual([
    {
      name: "Pot",
      fromMs: 0,
      toMs: 30000,
      coveredMs: 10000,
      nearest: { name: "BH", offsetMs: 20000 },
    },
    {
      name: "Pot",
      fromMs: 200000,
      toMs: 230000,
      coveredMs: 0,
      nearest: { name: "BH", offsetMs: -180000 },
    },
  ]);
  expect(burstCheck(row("WAR", [], 69), 300000, [])).toBeUndefined();
  expect(burstCheck(row("RDM", []), 1000, [])?.statuses.length).toBe(2);
});

test("a burst status that goes on the enemy is taken from the action's casts", () => {
  // Kunai's Bane (3906) is a debuff on the boss, so it is never among the NIN's statuses; its action is 36958.
  const cast = (actionId: number, times: number[]) =>
    ({ actionId, pet: false, times }) as unknown as SkillRow;
  const check = burstCheck(
    row(
      "NIN",
      [
        e(1878, "Div", [
          [10000, 30000],
          [130000, 150000],
        ]),
      ],
      100,
      [cast(36958, [12000, 290000])],
    ),
    295000,
    [],
  );
  expect(check?.statuses).toEqual([
    {
      effectId: 3906,
      name: "Kunai's Bane",
      actionId: 36958,
      fromCasts: true,
      uses: 2,
      windows: 2,
      cooling: [],
      missed: [{ fromMs: 130000, toMs: 150000, names: ["Div"] }],
    },
  ]);
});

test("burst rows line up each party buff window with every burst status and the potion", async () => {
  const { burstRows } = await import("./burst");
  const table = burstRows(
    row("DRG", [
      e(1864, "LC", [
        [10000, 30000],
        [145000, 165000],
      ]),
      e(786, "BL", [[12000, 32000]]),
      e(1878, "Div", [
        [20000, 40000],
        [130000, 150000],
      ]),
      e(49, "Medicated", [[8000, 38000]]),
    ]),
    300000,
    [],
  );
  expect(table?.statuses.map((s) => s.effectId)).toEqual([786, 1864]);
  expect(table?.rows).toEqual([
    {
      fromMs: 12000,
      toMs: 40000,
      cells: [
        { kind: "hit", atMs: 12000 },
        { kind: "hit", atMs: 10000 },
      ],
      potion: { kind: "hit", atMs: 8000 },
    },
    {
      fromMs: 130000,
      toMs: 150000,
      cells: [
        { kind: "miss", atMs: undefined },
        { kind: "late", atMs: 145000, lateMs: 15000 },
      ],
      potion: { kind: "none" },
    },
  ]);
  expect(burstRows(row("DRG", [], 69), 300000, [])).toBeUndefined();
});

test("the same burst from another player of the job is not the player's own use", () => {
  const check = burstCheck(
    row("RPR", [
      e(1878, "Div", [
        [10000, 30000],
        [130000, 150000],
      ]),
      {
        ...e(2599, "AC", [
          [10000, 30000],
          [130000, 150000],
        ]),
        own: [[10000, 30000]],
      },
    ]),
    300000,
    [],
  );
  const circle = check?.statuses.find((s) => s.effectId === 2599);
  expect(circle).toMatchObject({ uses: 1, windows: 2 });
  expect(circle?.missed.map((m) => m.fromMs)).toEqual([130000]);
});
