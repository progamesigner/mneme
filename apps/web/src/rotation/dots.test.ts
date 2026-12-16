import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { type DotCheck, dotCheck } from "./dots";

// WHM Dia 1871 (30 s); SGE Eukrasian Dosis III 2616 and Dyskrasia 3897; BRD Caustic Bite 1200 and Stormbite 1201.
const on = (
  kind: "add" | "remove",
  effectId: number,
  at: number,
  targetId = "40000001",
): OwnStatus => ({
  kind,
  effectId,
  self: false,
  targetId,
  at,
  durationMs: kind === "add" ? 30000 : undefined,
  count: 0,
});
const row = (c: DotCheck | undefined, id: number) =>
  c?.rows.find((r) => r.statusId === id);

test("uptime runs from apply to remove; an early refresh is clipping", () => {
  const c = dotCheck(
    "WHM",
    [on("add", 1871, 0), on("add", 1871, 20000), on("remove", 1871, 50000)],
    60000,
  );
  expect(row(c, 1871)).toEqual({
    statusId: 1871,
    actionId: 16532,
    uptime: (50000 / 60000) * 100,
    clipPerMinute: 10000,
    applications: 2,
    targets: 1,
  });
  expect(c?.target).toBe(95);
  expect(c?.percent).toBeCloseTo((50000 / 60000) * 100);
});

test("an apply without a remove runs to its last refresh plus the duration, cut at the pull end", () => {
  const ends = (adds: number[], durationMs: number) =>
    row(
      dotCheck(
        "WHM",
        adds.map((at) => on("add", 1871, at)),
        durationMs,
      ),
      1871,
    )?.uptime;
  expect(ends([0, 10000], 100000)).toBeCloseTo(40);
  expect(ends([50000], 60000)).toBeCloseTo((10000 / 60000) * 100);
});

test("uptime is the mean over the enemies it was put on", () => {
  const c = dotCheck(
    "WHM",
    [
      on("add", 1871, 0),
      on("add", 1871, 0, "40000002"),
      on("remove", 1871, 6000, "40000002"),
      on("add", 1871, 30000),
      on("add", 1871, 0, "10000002"), // not an enemy
      { ...on("add", 1871, 0), self: true },
    ],
    60000,
  );
  expect(row(c, 1871)?.targets).toBe(2);
  expect(row(c, 1871)?.uptime).toBeCloseTo(((1 + 0.1) / 2) * 100);
});

test("requirements sum their statuses; the rule is their mean", () => {
  const sge = dotCheck(
    "SGE",
    [on("add", 2616, 0), on("remove", 2616, 30000), on("add", 3897, 30000)],
    60000,
  );
  expect(sge?.percent).toBeCloseTo(100);
  const brd = dotCheck(
    "BRD",
    [on("add", 1200, 0), on("remove", 1200, 60000)],
    60000,
  );
  expect(brd?.percent).toBeCloseTo(50);
  expect(dotCheck("PLD", [], 60000)).toBeUndefined();
});
