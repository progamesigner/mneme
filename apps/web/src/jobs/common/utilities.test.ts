import { expect, test } from "vitest";
import { skills } from "../../rotation/test-fixtures";
import { jobInputOf } from "../fixture";
import { spareUses, utilities } from "./utilities";

const run = (
  job: string,
  casts: [number, number][],
  o: Partial<Parameters<typeof jobInputOf>[0]> = {},
) =>
  utilities.modules[0]?.(
    jobInputOf({ job, skills: skills(casts, []), ...o }),
  ) ?? { goals: [], findings: [] };

test("spare uses follow the charge model: full at the start, one use per recast", () => {
  // 40 s cooldown, used at 0 and 100 s in 120 s: before 0 nothing, after 0 a window to 60 s, then one after 100 s.
  expect(spareUses([0, 100000], 40000, 1, 120000, [])).toEqual([
    { from: 40000, to: 60000, extra: 1 },
  ]);
  // Never used: full from the start, uses at 0, 40 and 80 s (a use at 120 s itself cannot fit).
  expect(spareUses([], 40000, 1, 120000, [])).toEqual([
    { from: 0, to: 120000, extra: 4 },
  ]);
});

test("two charges: a spare charge counts until the next use needs it", () => {
  expect(spareUses([0, 90000], 60000, 2, 120000, [])).toEqual([
    { from: 0, to: 30000, extra: 1 },
    { from: 90000, to: 120000, extra: 1 },
  ]);
});

test("windows shorter than the forgiveness, and time spent dead, give nothing", () => {
  expect(spareUses([0, 40500], 40000, 1, 60000, [])).toEqual([]);
  expect(spareUses([0], 40000, 1, 60000, [[40000, 60000]])).toEqual([]);
});

test("a tracked action with spare uses is one minor estimated finding", () => {
  const r = run("WHM", [
    [7561, 0],
    [7561, 100000],
  ]);
  expect(r.findings.filter((f) => f.params["actionId"] === 7561)).toEqual([
    {
      job: "WHM",
      key: "common.utilities.unused",
      severity: "minor",
      confidence: "estimated",
      fromMs: 40000,
      toMs: 60000,
      evidence: [40000],
      impact: 1,
      params: { actionId: 7561, extra: 1, uses: 2 },
      source: "core/modules/UtilityActions.tsx",
    },
  ]);
});

test("jobs without tracked utilities, and fully used ones, return no finding", () => {
  expect(run("WAR", []).findings).toEqual([]);
  // Swiftcast and Lucid Dreaming every 40 and 60 s for the whole pull.
  const casts: [number, number][] = [
    [7561, 0],
    [7561, 40000],
    [7561, 80000],
    [7561, 120000],
    [7562, 0],
    [7562, 60000],
    [7562, 120000],
  ];
  expect(run("SGE", casts, { durationMs: 120000 }).findings).toEqual([]);
});

test("BLM tracks Triplecast and AST Lightspeed", () => {
  expect(run("BLM", []).findings.map((f) => f.params["actionId"])).toEqual([
    7561, 7421,
  ]);
  expect(
    run("AST", [])
      .findings.map((f) => f.params["actionId"])
      .sort(),
  ).toEqual([3606, 7561, 7562]);
});

test("tank ranged GCDs are counted over active time with a goal of none", () => {
  const r = run(
    "GNB",
    [
      [16143, 10000],
      [16143, 70000],
      [16143, 90000],
    ],
    {
      downtime: [[60000, 80000]],
    },
  );
  expect(r.goals).toEqual([
    {
      job: "GNB",
      key: "common.utilities.disengage",
      actual: 2,
      target: 0,
      unit: "count",
      higherIsBetter: false,
      confidence: "estimated",
      source: "core/modules/DisengageGcds.tsx",
    },
  ]);
  expect(r.findings).toEqual([
    {
      job: "GNB",
      key: "common.utilities.disengage",
      severity: "minor",
      confidence: "estimated",
      fromMs: 10000,
      toMs: 90000,
      evidence: [10000, 90000],
      impact: 2,
      params: { actionId: 16143, count: 2 },
      source: "core/modules/DisengageGcds.tsx",
    },
  ]);
  const none = run("WAR", []);
  expect(none.goals[0]).toMatchObject({ actual: 0, target: 0 });
  expect(none.findings).toEqual([]);
});
