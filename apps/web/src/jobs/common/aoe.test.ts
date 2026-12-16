import { describe, expect, test } from "vitest";
import { skills } from "../../rotation/test-fixtures";
import { jobInputOf } from "../fixture";
import { AOE_ACTIONS, aoeUsage } from "./aoe";

function cast(actionId: number, targets: number, at = 1000) {
  return skills([[actionId, at]], [actionId]).map((s) => ({
    ...s,
    enemies: [Array.from({ length: targets }, (_, i) => `4000000${i}`)],
  }));
}

describe("AoE target thresholds", () => {
  for (const [job, actions] of Object.entries(AOE_ACTIONS)) {
    for (const [actionId, minTargets] of actions) {
      test(`${job} ${actionId}: threshold is accepted, one fewer warns`, () => {
        const good = aoeUsage(
          jobInputOf({ job, skills: cast(actionId, minTargets) }),
        );
        expect(good.findings).toEqual([]);
        expect(good.goals[0]).toMatchObject({ actual: 1, target: 1 });
        const bad = aoeUsage(
          jobInputOf({ job, skills: cast(actionId, minTargets - 1) }),
        );
        expect(bad.goals[0]).toMatchObject({ actual: 0, target: 1 });
        expect(bad.findings).toEqual([
          {
            job,
            key: "common.aoe.usage",
            severity: "minor",
            confidence: "verified",
            fromMs: 1000,
            toMs: 1000,
            evidence: [1000],
            impact: 1,
            params: {
              actionId,
              count: 1,
              maxTargets: minTargets - 1,
              minTargets,
            },
            source: expect.any(String),
          },
        ]);
      });
    }
  }
});

test("BLM Seiryu regression: Flare at 39.190 s and Freeze at 134.742 s", () => {
  const r = aoeUsage(
    jobInputOf({
      job: "BLM",
      durationMs: 649500,
      skills: [
        ...Array.from({ length: 14 }, (_, i) =>
          cast(162, 2, 200000 + i * 2500),
        ).flat(),
        ...cast(162, 1, 39190),
        ...cast(159, 2, 134742),
      ],
    }),
  );
  expect(r.findings.map(({ fromMs, params }) => ({ fromMs, params }))).toEqual([
    {
      fromMs: 39190,
      params: { actionId: 162, count: 1, maxTargets: 1, minTargets: 2 },
    },
    {
      fromMs: 134742,
      params: { actionId: 159, count: 1, maxTargets: 2, minTargets: 3 },
    },
  ]);
  expect(r.goals[0]).toMatchObject({ actual: 14, target: 16 });
});

test("no warning for pets, misses, zero targets, combo followups or AoE without an alternative", () => {
  const s = cast(7422, 1);
  const r = aoeUsage(
    jobInputOf({
      job: "BLM",
      skills: [
        ...s.map((x) => ({ ...x, pet: true })),
        ...s.map((x) => ({ ...x, hit: [false] })),
        ...cast(7422, 0),
        ...cast(36989, 1),
      ],
    }),
  );
  expect(r.findings).toEqual([]);
  expect(r.goals[0]).toMatchObject({ actual: 0, target: 0 });
  expect(
    aoeUsage(jobInputOf({ job: "WAR", skills: cast(16462, 1) })).findings,
  ).toEqual([]);
});

test("only active casts count, with inclusive start and exclusive end", () => {
  const r = aoeUsage(
    jobInputOf({
      job: "BLM",
      durationMs: 10000,
      dead: [[2000, 4000]],
      downtime: [[6000, 8000]],
      skills: [0, 2000, 3999, 4000, 6000, 7999, 8000, 10000].flatMap((t) =>
        cast(7422, 1, t),
      ),
    }),
  );
  expect(r.findings.map((f) => f.evidence)).toEqual([[0, 4000, 8000]]);
  expect(r.goals[0]?.target).toBe(3);
});

test.each([
  [1, "minor"],
  [3, "minor"],
  [4, "medium"],
  [6, "medium"],
  [7, "major"],
])("%i incorrect choices use the upstream %s severity", (n, severity) => {
  const r = aoeUsage(
    jobInputOf({
      job: "BLM",
      skills: Array.from({ length: Number(n) }, (_, i) =>
        cast(7422, 1, i * 1000),
      ).flat(),
    }),
  );
  // One finding per action, carrying every short cast.
  expect(r.findings).toHaveLength(1);
  expect(r.findings[0]).toMatchObject({ severity, impact: Number(n) });
  expect(r.findings[0]?.evidence).toHaveLength(Number(n));
});

test("short casts of two actions give one finding each, spanning their casts", () => {
  const r = aoeUsage(
    jobInputOf({
      job: "BLM",
      skills: [
        ...cast(162, 1, 5000),
        ...cast(7422, 1, 2000),
        ...cast(162, 1, 9000),
      ],
    }),
  );
  expect(
    r.findings.map(({ fromMs, toMs, params }) => [
      params["actionId"],
      fromMs,
      toMs,
      params["count"],
    ]),
  ).toEqual([
    [162, 5000, 9000, 2],
    [7422, 2000, 2000, 1],
  ]);
  expect(r.findings.every((f) => f.severity === "minor")).toBe(true);
});

test("unsupported jobs and level sync produce no result", () => {
  expect(aoeUsage(jobInputOf({ job: "PLD" }))).toEqual({
    goals: [],
    findings: [],
  });
  expect(
    aoeUsage(jobInputOf({ job: "BLM", level: 90, skills: cast(7422, 1) })),
  ).toEqual({ goals: [], findings: [] });
});
