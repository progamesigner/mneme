import type { RaidwideWindow } from "@review/source-act";
import { expect, test } from "vitest";
import { raidwidesOf } from "./raidwides";
import { buildReport } from "./report";
import { syntheticLog } from "./synthetic-log";

const target = (
  actor: string,
  damage: number,
  mitigation: number[],
  hp = 50000,
) => ({
  actor,
  damage,
  hp,
  maxHp: 100000,
  mitigation,
});
const members = new Set([0x10000001, 0x10000002, 0x10000003, 0x10000004]);

test("raidwides need 75% of members hit; coverage puts enemy debuffs first, then by members covered", () => {
  const window: RaidwideWindow = {
    windowId: 1,
    startMs: 1000,
    endMs: 9000,
    statuses: [
      { id: 0x4a9, kind: "d", name: "Reprisal" },
      { id: 0xa31, kind: "s", name: "Eukrasian Prognosis" },
      { id: 0xa3a, kind: "t", name: "Kerachole" },
    ],
    hits: [
      {
        timeMs: 3000,
        lineNumber: 5,
        sourceId: "40000001",
        actionId: 1,
        actionName: "Raid",
        targets: [
          target("10000001", 30000, [0xa3a]),
          target("10000002", 60000, [0xa3a, 0xa31]),
          target("10000003", 10000, [0xa31]),
          target("10000009", 99999, []), // not a member
        ],
        enemy: [0x4a9],
      },
      {
        timeMs: 4000,
        lineNumber: 6,
        sourceId: "40000001",
        actionId: 2,
        actionName: "Bare",
        targets: [
          target("10000001", 1000, [0xa3a]),
          target("10000002", 1000, []),
          target("10000003", 1000, []),
        ],
        enemy: [],
      },
      {
        timeMs: 5000,
        lineNumber: 7,
        sourceId: "40000001",
        actionId: 3,
        actionName: "Two members",
        targets: [
          target("10000001", 1000, []),
          target("10000002", 1000, []),
          target("10000009", 1, []),
        ],
        enemy: [],
      },
    ],
  };
  expect(raidwidesOf(window, 1000, members)).toEqual([
    {
      offsetMs: 2000,
      actionId: 1,
      action: "Raid",
      hit: 3,
      damage: 100000,
      lowest: 0,
      coverage: [
        { id: 0x4a9, name: "Reprisal", kind: "d", count: 3 },
        { id: 0xa31, name: "Eukrasian Prognosis", kind: "s", count: 2 },
        { id: 0xa3a, name: "Kerachole", kind: "t", count: 2 },
      ],
      unmitigated: false,
      targets: [
        { player: 0x10000001, damage: 30000, left: 0.2, mitigation: [0xa3a] },
        {
          player: 0x10000002,
          damage: 60000,
          left: 0,
          mitigation: [0xa3a, 0xa31],
        },
        { player: 0x10000003, damage: 10000, left: 0.4, mitigation: [0xa31] },
      ],
    },
    {
      offsetMs: 3000,
      actionId: 2,
      action: "Bare",
      hit: 3,
      damage: 3000,
      lowest: 0.49,
      coverage: [{ id: 0xa3a, name: "Kerachole", kind: "t", count: 1 }],
      unmitigated: true,
      targets: [
        { player: 0x10000001, damage: 1000, left: 0.49, mitigation: [0xa3a] },
        { player: 0x10000002, damage: 1000, left: 0.49, mitigation: [] },
        { player: 0x10000003, damage: 1000, left: 0.49, mitigation: [] },
      ],
    },
  ]);
  expect(raidwidesOf(window, 1000, new Set())).toEqual([]);
  expect(raidwidesOf(undefined, 1000, members)).toEqual([]);
});

test("a member hit without logged HP has no HP left, rather than a guess", () => {
  const window: RaidwideWindow = {
    windowId: 1,
    startMs: 0,
    endMs: 9000,
    statuses: [],
    hits: [
      {
        timeMs: 10,
        lineNumber: 2,
        sourceId: "40000001",
        actionId: 1,
        actionName: "Raid",
        targets: [
          target("10000001", 5, []),
          { ...target("10000002", 5, []), hp: undefined },
          { ...target("10000003", 5, []), maxHp: 0 },
        ],
        enemy: [],
      },
    ],
  };
  const [hit] = raidwidesOf(window, 0, members);
  expect(hit?.targets?.map((t) => t.left)).toEqual([
    0.49995,
    undefined,
    undefined,
  ]);
  expect(hit?.lowest).toBe(0.49995);
});

// The report numbers each member hit like its rows, and their figures add up to the hit's.
test("a report's raidwides list each member hit by their member number", () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  let seen = 0;
  for (const w of report.windows) {
    const players = new Set(w.rows.map((r) => r.player));
    for (const r of w.raidwides) {
      seen++;
      const targets = r.targets ?? [];
      expect(r.targets).toHaveLength(r.hit);
      expect(targets.every((t) => players.has(t.player))).toBe(true);
      const numbers = targets.map((t) => t.player);
      expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
      expect(targets.reduce((sum, t) => sum + t.damage, 0)).toBe(r.damage);
      const left = targets.flatMap((t) =>
        t.left === undefined ? [] : [t.left],
      );
      expect(r.lowest).toBe(left.length ? Math.min(...left) : undefined);
      for (const c of r.coverage)
        if (c.kind !== "d")
          expect(
            targets.filter((t) => t.mitigation.includes(c.id)),
          ).toHaveLength(c.count);
    }
  }
  expect(seen).toBeGreaterThan(0);
});

// One hit on the four members with the given damage to each, all at 100,000 max HP unless set.
const hitWith = (hits: readonly (readonly [number, number | undefined])[]) =>
  raidwidesOf(
    {
      windowId: 1,
      startMs: 0,
      endMs: 9000,
      statuses: [],
      hits: [
        {
          timeMs: 10,
          lineNumber: 2,
          sourceId: "40000001",
          actionId: 1,
          actionName: "Raid",
          targets: hits.map(([damage, maxHp], i) => ({
            ...target(`1000000${i + 1}`, damage, []),
            maxHp,
          })),
          enemy: [],
        },
      ],
    },
    0,
    members,
  )[0];

test("a wipe attack is a raidwide that dealt over half the members with max HP at least five times it", () => {
  expect(
    hitWith([
      [500000, 100000],
      [500000, 100000],
      [500000, 100000],
      [500000, 100000],
    ])?.wipe,
  ).toBe(true);
  expect(
    hitWith([
      [499999, 100000],
      [499999, 100000],
      [499999, 100000],
      [499999, 100000],
    ])?.wipe,
  ).toBeUndefined();
  // One immune member takes nothing; the rest still make a majority.
  expect(
    hitWith([
      [0, 100000],
      [600000, 100000],
      [600000, 100000],
      [600000, 100000],
    ])?.wipe,
  ).toBe(true);
  // Exactly half is not over half.
  expect(
    hitWith([
      [0, 100000],
      [0, 100000],
      [600000, 100000],
      [600000, 100000],
    ])?.wipe,
  ).toBeUndefined();
  // Members with no max HP logged are left out of the count, and with none logged nothing is a wipe attack.
  expect(
    hitWith([
      [0, undefined],
      [0, 0],
      [600000, 100000],
      [600000, 100000],
    ])?.wipe,
  ).toBe(true);
  expect(
    hitWith([
      [600000, undefined],
      [600000, undefined],
      [600000, undefined],
      [600000, 0],
    ])?.wipe,
  ).toBeUndefined();
});
