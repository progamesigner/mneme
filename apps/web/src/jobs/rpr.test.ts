import { expect, test } from "vitest";
import { skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import {
  rprDesign,
  rprDrift,
  rprExecutioner,
  rprHarvestMoon,
  rprReaver,
} from "./rpr";

const input = (casts: [number, number][], extra = {}) =>
  jobInputOf({
    job: "RPR",
    durationMs: 30000,
    skills: skills(
      casts,
      casts
        .filter((c) => ![24393, 24389, 24390, 24391, 24392].includes(c[0]))
        .map((c) => c[0]),
    ),
    ...extra,
  });
const status = (at: number, kind: "add" | "remove", targetId = "40000001") => ({
  kind,
  effectId: 2586,
  self: false,
  targetId,
  at,
  durationMs: 30000,
  count: 0,
});
test("Death's Design covers active enemy damage casts, with exact evidence for a miss", () => {
  expect(
    rprDesign(input([[24373, 1000]], { statusEvents: [status(0, "add")] }))
      .findings,
  ).toEqual([]);
  expect(
    rprDesign(
      input(
        [
          [24373, 1000],
          [24373, 5000],
        ],
        { statusEvents: [status(0, "add"), status(2500, "remove")] },
      ),
    ).findings,
  ).toEqual([
    {
      job: "RPR",
      key: "job.RPR.deathsDesign",
      severity: "medium",
      confidence: "verified",
      fromMs: 5000,
      toMs: 5000,
      evidence: [5000],
      impact: 1,
      params: { unbuffed: 1, total: 2 },
      source: "rpr/modules/DeathsDesign.tsx",
    },
  ]);
});
test("Design ignores applying GCD, inactive casts, sync, and flags absent status data as missing", () => {
  expect(
    rprDesign(input([[24378, 0]], { statusEvents: [status(0, "add")] }))
      .findings,
  ).toEqual([]);
  expect(
    rprDesign(
      input([[24373, 5000]], {
        statusEvents: [status(0, "add"), status(2500, "remove")],
        downtime: [[2500, 30000]],
      }),
    ).findings,
  ).toEqual([]);
  expect(rprDesign(input([[24373, 1000]], { level: 69 })).goals).toEqual([]);
  expect(rprDesign(input([[24373, 1000]])).findings[0]).toMatchObject({
    confidence: "missing",
    impact: 0,
  });
  expect(
    rprDesign(input([[24373, 30000]], { statusEvents: [status(0, "add")] }))
      .findings,
  ).toEqual([]);
});
test.each([
  [rprExecutioner, 24393, 36970, 36971, 2, "executioner"],
  [rprReaver, 24389, 24382, 24383, 1, "reaver"],
] as const)(
  "RPR stacks consumed or lost (%s)",
  (run, gain, one, two, n, key) => {
    const correct: [number, number][] = [
      [gain, 0],
      [one, 2500],
      ...(n === 2 ? [[two, 5000] as [number, number]] : []),
    ];
    expect(run(input(correct)).findings).toEqual([]);
    expect(
      run(
        input([
          [gain, 0],
          [24373, 2500],
        ]),
      ).findings,
    ).toEqual([
      {
        job: "RPR",
        key: `job.RPR.${key}`,
        severity: n === 2 ? "major" : "medium",
        confidence: "estimated",
        fromMs: 0,
        toMs: 2500,
        evidence: [0, 2500],
        impact: n,
        params: { lost: n },
        source: `rpr/modules/${n === 2 ? "Executioner" : "Reaver"}.tsx`,
      },
    ]);
    expect(run(input([[gain, 0]], { durationMs: 1000 })).findings).toEqual([]);
    expect(
      run(
        input(
          [
            [gain, 0],
            [24373, 5000],
          ],
          { deaths: [2500] },
        ),
      ).findings,
    ).toEqual([]);
    expect(
      run(
        input(
          [
            [gain, 0],
            [24373, 5000],
          ],
          { downtime: [[1000, 5001]] },
        ),
      ).findings,
    ).toEqual([]);
    expect(
      run(
        input(
          [
            [gain, 0],
            [24373, 2500],
          ],
          { level: 69 },
        ),
      ).goals,
    ).toEqual([]);
  },
);
test("Harvest Moon opportunities require six continuous seconds alive in downtime and later active time", () => {
  expect(rprHarvestMoon(input([[24388, 0]])).findings).toEqual([]);
  expect(rprHarvestMoon(input([])).findings[0]).toMatchObject({
    key: "job.RPR.harvestMoon",
    confidence: "estimated",
    impact: 1,
    params: { actual: 0, expected: 1 },
  });
  expect(
    rprHarvestMoon(
      input(
        [
          [24388, 0],
          [24388, 20000],
        ],
        { downtime: [[5000, 11000]] },
      ),
    ).goals[0],
  ).toMatchObject({ actual: 2, target: 2 });
  expect(
    rprHarvestMoon(input([[24388, 0]], { downtime: [[5000, 10999]] })).findings,
  ).toEqual([]);
  expect(
    rprHarvestMoon(
      input([[24388, 0]], { downtime: [[5000, 11000]], dead: [[6000, 7000]] }),
    ).findings,
  ).toEqual([]);
  expect(
    rprHarvestMoon(input([[24388, 0]], { downtime: [[5000, 30000]] })).findings,
  ).toEqual([]);
});
test("Gluttony drift uses active delay, allows opener and burst alignment, exact thresholds", () => {
  expect(
    rprDrift(
      input(
        [
          [24393, 10000],
          [24393, 73000],
        ],
        { durationMs: 200000 },
      ),
    ).findings,
  ).toEqual([]);
  expect(
    rprDrift(
      input(
        [
          [24393, 10000],
          [24393, 74000],
        ],
        { durationMs: 200000 },
      ),
    ).findings[0],
  ).toMatchObject({
    fromMs: 70000,
    toMs: 74000,
    impact: 4000,
    params: { delayMs: 4000, allowanceMs: 3000 },
  });
  expect(
    rprDrift(
      input(
        [
          [24393, 10000],
          [24393, 80000],
        ],
        { durationMs: 200000, downtime: [[70000, 80000]] },
      ),
    ).findings,
  ).toEqual([]);
  expect(
    rprDrift(
      input(
        [
          [24393, 60000],
          [24393, 140000],
        ],
        { durationMs: 200000 },
      ),
    ).findings,
  ).toEqual([]);
  expect(
    rprDrift(
      input(
        [
          [24393, 60000],
          [24393, 140001],
        ],
        { durationMs: 200000 },
      ),
    ).findings,
  ).toHaveLength(1);
  expect(
    rprDrift(
      input(
        [
          [24393, 10000],
          [24393, 80000],
        ],
        { durationMs: 200000, deaths: [75000] },
      ),
    ).findings,
  ).toEqual([]);
});

test("Design coverage is per enemy and respects a reapplication after removal", () => {
  const base = skills([[24373, 5000]], [24373]);
  const skill = base[0];
  if (!skill) throw new Error("missing test cast");
  const r = rprDesign(
    input([], {
      skills: [{ ...skill, enemies: [["40000001", "40000002"]] }],
      statusEvents: [status(0, "add")],
    }),
  );
  expect(r.goals[0]?.actual).toBe(0);
  expect(
    rprDesign(
      input([[24373, 5000]], {
        statusEvents: [
          status(0, "add"),
          status(2500, "remove"),
          status(4000, "add"),
        ],
      }),
    ).findings,
  ).toEqual([]);
});
test("Gluttony drift skips a lone opener and below-level-cap casts", () => {
  expect(rprDrift(input([[24393, 15000]])).goals).toEqual([]);
  expect(
    rprDrift(
      input(
        [
          [24393, 0],
          [24393, 90000],
        ],
        { durationMs: 120000, level: 69 },
      ),
    ).findings,
  ).toEqual([]);
});
test("Harvest Moon skips synced and wholly unavailable windows", () => {
  expect(rprHarvestMoon(input([], { level: 69 }))).toEqual({
    goals: [],
    findings: [],
  });
  expect(rprHarvestMoon(input([], { dead: [[0, 30000]] }))).toEqual({
    goals: [],
    findings: [],
  });
});
