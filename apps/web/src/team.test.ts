import { expect, test } from "vitest";
import type { RaidwideReport } from "./raidwides";
import type { DeathReport, FileWindow, SkillRow } from "./report";
import {
  burstAligned,
  damageSources,
  gcdUptime,
  missedBursts,
  pullDps,
  sortMembers,
  teamFindings,
} from "./team";
import type { FightTrend } from "./trends";

const death = (player: number, afterEnd = false) =>
  ({
    player,
    offsetMs: 1000 * player,
    afterEnd,
    recap: [],
  }) as unknown as DeathReport;
const raid = (offsetMs: number, unmitigated: boolean) =>
  ({ offsetMs, unmitigated }) as unknown as RaidwideReport;

test("GCD uptime is the rolling share of the active time between the first and last GCD", () => {
  expect(gcdUptime(undefined)).toBeUndefined();
  expect(
    gcdUptime({ idleMs: 0, spanMs: 0, activeMs: 0 } as never),
  ).toBeUndefined();
  // Downtime and dead time are out of activeMs, as they are out of idleMs.
  expect(
    gcdUptime({ idleMs: 5000, spanMs: 130000, activeMs: 100000 } as never),
  ).toBe(0.95);
});

test("missed burst windows add up over statuses", () => {
  expect(missedBursts(undefined)).toBe(0);
  expect(
    missedBursts({ statuses: [{ missed: [1, 2] }, { missed: [3] }] } as never),
  ).toBe(3);
});

test("findings: first death inside the window, bare raidwides, most missed bursts, lowest uptime under 95%", () => {
  const found = teamFindings(
    {
      deaths: [death(3, true), death(5), death(2)],
      raidwides: [raid(10, false), raid(20, true), raid(30, true)],
    },
    [
      { player: 1, uptime: 0.99, idleMs: 100, missed: 1 },
      { player: 2, uptime: 0.9, idleMs: 9000, missed: 2 },
      { player: 4, uptime: 0.93, idleMs: 7000, missed: 2 },
    ],
  );
  expect(found.map((f) => f.kind)).toEqual([
    "death",
    "raidwide",
    "burst",
    "gcd",
  ]);
  expect(found[0]).toMatchObject({ deathIndex: 1 });
  expect(found[1]).toMatchObject({ count: 2, offsetMs: 20 });
  expect(found[2]).toMatchObject({ player: 2, missed: 2 });
  expect(found[3]).toMatchObject({ player: 2, uptime: 0.9 });
});

test("a clean pull has no findings", () => {
  expect(
    teamFindings({ deaths: [death(1, true)], raidwides: [raid(1, false)] }, [
      { player: 1, uptime: 0.97, idleMs: 0, missed: 0 },
      { player: 2, uptime: undefined, idleMs: 0, missed: 0 },
    ]),
  ).toEqual([]);
});

test("each pull's DPS for one player, undefined where absent", () => {
  const pull = (rows: { player: number; dps: number }[]) => ({
    window: { rows } as unknown as FileWindow,
    number: 1,
    remaining: 0,
  });
  const fight = {
    pulls: [
      pull([{ player: 1, dps: 10 }]),
      pull([]),
      pull([{ player: 1, dps: 30 }]),
    ],
  } as unknown as FightTrend<FileWindow>;
  expect(pullDps(fight, 1)).toEqual([10, undefined, 30]);
  expect(pullDps(undefined, 1)).toEqual([]);
});

test("members sort by a column with missing values last and ties in report order", () => {
  const rows = [
    { player: 1, v: 5 },
    { player: 2, v: undefined },
    { player: 3, v: 9 },
    { player: 4, v: 5 },
  ];
  const order = (d: "ascending" | "descending") =>
    sortMembers(rows, (r) => r.v, d).map((r) => r.player);
  expect(order("descending")).toEqual([3, 1, 4, 2]);
  expect(order("ascending")).toEqual([1, 4, 3, 2]);
});

test("burst alignment counts overlapped windows over all statuses", () => {
  expect(burstAligned(undefined)).toEqual({ hit: 0, total: 0 });
  const burst = {
    statuses: [
      { windows: 4, missed: [{}] },
      { windows: 3, missed: [] },
    ],
  } as never;
  expect(burstAligned(burst)).toEqual({ hit: 6, total: 7 });
});

test("damage sources keep the top skills and sum the rest", () => {
  const skill = (actionId: number, damage: number, casts: number) =>
    ({ actionId, damage, casts }) as unknown as SkillRow;
  const { top, rest } = damageSources(
    [
      skill(1, 10, 1),
      skill(2, 0, 5),
      skill(3, 30, 2),
      skill(4, 20, 3),
      skill(5, 5, 4),
    ],
    2,
  );
  expect(top.map((k) => k.actionId)).toEqual([3, 4]);
  expect(rest).toEqual({ count: 2, damage: 15, casts: 5 });
});
