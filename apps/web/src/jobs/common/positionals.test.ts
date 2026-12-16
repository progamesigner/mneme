import { expect, test } from "vitest";
import { skills } from "../../rotation/test-fixtures";
import { jobInputOf } from "../fixture";
import { positionals } from "./positionals";

const run = (
  job: string,
  actionId: number,
  bonuses: readonly (number | undefined)[],
  options: Partial<Parameters<typeof jobInputOf>[0]> = {},
) => {
  const s = skills(
    bonuses.map((_, i) => [actionId, 1000 + i * 2500]),
    [actionId],
  );
  return positionals.modules[0]?.(
    jobInputOf({
      job,
      skills: s.map((s) => ({ ...s, bonusPercent: bonuses })),
      ...options,
    }),
  );
};

test.each([
  ["DRG", 25772, 58],
  ["DRG", 3554, 22],
  ["DRG", 3556, 58],
  ["SAM", 7481, 61],
  ["SAM", 7482, 23],
  ["RPR", 24382, 9],
  ["RPR", 24383, 10],
  ["RPR", 36970, 7],
  ["RPR", 36971, 7],
  ["MNK", 66, 15],
  ["MNK", 56, 13],
  ["MNK", 36947, 12],
  ["NIN", 3563, 54],
  ["NIN", 2255, 54],
  ["NIN", 2258, 25],
  ["VPR", 34612, 70],
  ["VPR", 34610, 70],
  ["VPR", 34613, 70],
  ["VPR", 34611, 70],
  ["VPR", 34621, 8],
  ["VPR", 34622, 8],
] as const)(
  "%s action %i bonus %i meets the positional goal",
  (job, id, hit) => {
    expect(run(job, id, [hit])).toEqual({
      goals: [
        expect.objectContaining({
          key: "common.positionals.hit",
          actual: 100,
          target: 100,
        }),
      ],
      findings: [],
    });
  },
);

test("combo-only bonuses are misses, and evidence identifies every affected cast", () => {
  expect(run("SAM", 7481, [61, 56, 0])).toEqual({
    goals: [
      {
        job: "SAM",
        key: "common.positionals.hit",
        actual: (1 / 3) * 100,
        target: 100,
        unit: "percent",
        higherIsBetter: true,
        confidence: "verified",
        source: "core/modules/Positionals.tsx",
      },
    ],
    findings: [
      {
        job: "SAM",
        key: "common.positionals.missed",
        severity: "minor",
        confidence: "verified",
        fromMs: 3500,
        toMs: 6000,
        evidence: [3500, 6000],
        impact: 2,
        params: { actionId: 7481, missed: 2, total: 3 },
        source: "core/modules/Positionals.tsx",
      },
    ],
  });
  expect(run("DRG", 3554, [53])?.findings[0]?.params["missed"]).toBe(1);
});

test.each([
  ["MNK", 66, 0],
  ["NIN", 2255, 47],
  ["VPR", 34612, 64],
  ["RPR", 24382, 0],
  ["RPR", 36970, 0],
] as const)("%s action %i detects missed bonus %i", (job, id, miss) => {
  expect(run(job, id, [miss])?.findings[0]).toMatchObject({
    key: "common.positionals.missed",
    impact: 1,
  });
});

test("missing bonus data gives no positional advice and does not count as a miss", () => {
  const result = run("RPR", 36970, [undefined]);
  expect(result?.goals).toEqual([]);
  expect(result?.findings).toEqual([
    expect.objectContaining({
      key: "common.positionals.missing",
      confidence: "missing",
      impact: 0,
      params: { missing: "damage bonusPercent", count: 1 },
    }),
  ]);
});

test("pet actions, non-hits, downtime, death and synced rows do not warn", () => {
  const s = skills(
    [
      [7481, 1000],
      [7481, 3500],
      [7481, 6000],
    ],
    [7481],
  );
  expect(
    run("SAM", 7481, [0, 0, 0], { downtime: [[0, 3000]], dead: [[3000, 9000]] })
      ?.findings,
  ).toEqual([]);
  expect(run("SAM", 7481, [0], { level: 99 })?.findings).toEqual([]);
  expect(run("WHM", 7481, [0])?.findings).toEqual([]);
  expect(
    run("SAM", 7481, [0], { skills: s.map((s) => ({ ...s, pet: true })) })
      ?.findings,
  ).toEqual([]);
  expect(
    run("SAM", 7481, [0], {
      skills: s.map((s) => ({ ...s, hit: [false, false, false] })),
    })?.findings,
  ).toEqual([]);
});

test("opener misses count, active spans exclude their right boundary, and the final endpoint counts", () => {
  const s = skills(
    [
      [7481, 0],
      [7481, 3000],
      [7481, 6000],
      [7481, 9000],
    ],
    [7481],
  );
  const result = run("SAM", 7481, [], {
    durationMs: 9000,
    downtime: [[3000, 6000]],
    skills: s.map((s) => ({ ...s, bonusPercent: [0, 0, 61, 61] })),
  });
  expect(result?.goals[0]?.actual).toBeCloseTo(200 / 3);
  expect(result?.findings[0]?.evidence).toEqual([0]);
});
