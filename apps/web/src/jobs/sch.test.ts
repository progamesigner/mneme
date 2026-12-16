import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { aetherflow, aetherflowDrift, tincture } from "./sch";

const ctx = (casts: [number, number][]) =>
  jobInputOf({ job: "SCH", skills: skills(casts, []) });
test("three stacks spent before the next Aetherflow have no waste", () => {
  expect(
    aetherflow(
      ctx([
        [166, 0],
        [167, 1000],
        [167, 2000],
        [167, 3000],
        [166, 60000],
      ]),
    ).findings,
  ).toEqual([]);
});
test("refilling over remaining stacks records estimated waste", () => {
  expect(
    aetherflow(
      ctx([
        [166, 0],
        [167, 1000],
        [166, 60000],
      ]),
    ).findings,
  ).toEqual([
    {
      job: "SCH",
      key: "job.SCH.aetherflow",
      severity: "medium",
      confidence: "estimated",
      fromMs: 60000,
      toMs: 60000,
      evidence: [60000],
      impact: 2,
      params: { stacks: 2 },
      source: "sch/modules/Aetherflow.tsx",
    },
  ]);
});
test("Recitation makes Indomitability free, including its removal timestamp", () => {
  const i = ctx([
    [166, 0],
    [3583, 1000],
    [166, 60000],
  ]);
  expect(
    aetherflow({
      ...i,
      row: { ...i.row, effects: [effect(1896, [[0, 1000]])] },
    }).findings[0]?.params["stacks"],
  ).toBe(3);
});
test("unspent last-window stacks, death losses and level sync are not refill waste", () => {
  expect(aetherflow(ctx([[166, 0]])).findings).toEqual([]);
  expect(
    aetherflow({
      ...ctx([
        [166, 0],
        [166, 60000],
      ]),
      deaths: [30000],
    }).findings,
  ).toEqual([]);
  expect(
    aetherflow({
      ...ctx([
        [166, 0],
        [166, 60000],
      ]),
      row: { ...ctx([]).row, level: 50 },
    }).goals,
  ).toEqual([]);
});
test("drift has a first-use anchor and discounts downtime recovery", () => {
  expect(
    aetherflowDrift(
      ctx([
        [166, 20000],
        [166, 80000],
      ]),
    ).findings,
  ).toEqual([]);
  const bad = aetherflowDrift({
    ...ctx([
      [166, 0],
      [166, 130000],
    ]),
    durationMs: 140000,
    active: [[0, 140000]],
    activeMs: 140000,
  });
  expect(bad.findings[0]).toMatchObject({
    key: "job.SCH.aetherflowDrift",
    fromMs: 60000,
    toMs: 130000,
    impact: 70000,
    params: { actionId: 166, heldMs: 70000, missed: 1 },
  });
  expect(
    aetherflowDrift(
      jobInputOf({
        job: "SCH",
        durationMs: 140000,
        skills: skills(
          [
            [166, 0],
            [166, 127500],
          ],
          [],
        ),
        downtime: [[60000, 120000]],
      }),
    ).findings,
  ).toEqual([]);
});
test("drift warns only at one complete lost cooldown", () => {
  expect(
    aetherflowDrift(
      jobInputOf({
        job: "SCH",
        durationMs: 119999,
        skills: skills([[166, 0]], []),
      }),
    ).findings,
  ).toEqual([]);
  expect(aetherflowDrift(ctx([[166, 0]])).findings).toHaveLength(1);
});
test("SCH tincture only observes uses, never invents an expected action threshold", () => {
  expect(
    tincture(
      jobInputOf({
        job: "SCH",
        effects: [
          effect(49, [
            [0, 30000],
            [90000, 120000],
          ]),
        ],
      }),
    ),
  ).toMatchObject({
    goals: [{ actual: 2, target: 2, unit: "count" }],
    findings: [],
  });
  expect(tincture(ctx([])).findings).toEqual([]);
});

test("Dissipation drift uses its 180-second cooldown and no unknown opener", () => {
  const r = aetherflowDrift(
    jobInputOf({
      job: "SCH",
      durationMs: 360000,
      skills: skills([[3587, 0]], []),
    }),
  );
  expect(r.findings[0]).toMatchObject({
    key: "job.SCH.dissipationDrift",
    fromMs: 180000,
    toMs: 360000,
    params: { actionId: 3587, heldMs: 180000, missed: 1 },
  });
  expect(
    aetherflowDrift(
      jobInputOf({
        job: "SCH",
        durationMs: 360000,
        skills: skills([[3587, 0]], []),
        dead: [[180000, 360000]],
      }),
    ).findings,
  ).toEqual([]);
});
