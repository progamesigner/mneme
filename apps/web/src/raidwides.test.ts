import type { RaidwideWindow } from "@review/source-act";
import { expect, test } from "vitest";
import { raidwidesOf } from "./raidwides";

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
    },
  ]);
  expect(raidwidesOf(window, 1000, new Set())).toEqual([]);
  expect(raidwidesOf(undefined, 1000, members)).toEqual([]);
});
