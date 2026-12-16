import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { samBuffs, samSen } from "./sam";

test.each([1298, 1299])(
  "SAM buff %i: maintained, dropped, unavailable, boundary",
  (id) => {
    const run = (spans: [number, number][], extra = {}) =>
      samBuffs(
        jobInputOf({
          job: "SAM",
          durationMs: 100000,
          effects: [
            effect(1298, [[0, 100000]]),
            effect(1299, [[0, 100000]]),
          ].map((e) => (e.effectId === id ? effect(id, spans) : e)),
          ...extra,
        }),
      );
    expect(run([[0, 100000]]).findings).toEqual([]);
    expect(run([[0, 50000]]).findings).toEqual([
      expect.objectContaining({
        key: id === 1298 ? "job.SAM.fugetsu" : "job.SAM.fuka",
        severity: "major",
        confidence: "verified",
        fromMs: 50000,
        toMs: 100000,
        evidence: [],
        impact: 50000,
        params: { uptime: 50, target: 95, drops: 1, uptimeFull: 50 },
        source: "sam/modules/Buffs.tsx",
      }),
    ]);
    expect(
      run([[0, 50000]], { downtime: [[50000, 75000]], dead: [[75000, 100000]] })
        .findings,
    ).toEqual([]);
    // Opener grace: the buff may first come up by the third GCD (7.5 s at 2.5 s).
    expect(run([[7500, 100000]]).findings).toEqual([]);
    expect(run([[7500, 100000]]).goals[0]?.actual).toBe(100);
    // 95% boundary on the rest: a 5 s drop is on target, 5.001 s is not.
    expect(
      run([
        [0, 40000],
        [45000, 100000],
      ]).findings,
    ).toEqual([]);
    expect(
      run([
        [0, 40000],
        [45001, 100000],
      ]).findings,
    ).toHaveLength(1);
    expect(run([], { level: 90 }).goals).toEqual([]);
  },
);

const senInput = (casts: [number, number][], combo = true, extra = {}) =>
  jobInputOf({
    job: "SAM",
    skills: skills(
      casts,
      casts.map((c) => c[0]),
    ).map((s) => ({ ...s, combo: s.times.map(() => combo) })),
    ...extra,
  });
test("Sen consumption preserves distinct seals", () => {
  expect(
    samSen(
      senInput([
        [7480, 0],
        [7481, 2500],
        [7482, 5000],
        [7487, 7500],
        [7480, 10000],
      ]),
    ).findings,
  ).toEqual([]);
});
test("Sen overwrite identifies both casts and one lost seal", () => {
  expect(
    samSen(
      senInput([
        [7480, 0],
        [7480, 2500],
      ]),
    ).findings,
  ).toEqual([
    {
      job: "SAM",
      key: "job.SAM.sen",
      severity: "minor",
      confidence: "verified",
      fromMs: 0,
      toMs: 2500,
      evidence: [0, 2500],
      impact: 1,
      params: { wasted: 1, reason: "overwrite" },
      source: "sam/modules/Sen.tsx",
    },
  ]);
});
test("broken combos generate no Sen; death clears seals without duplicating death advice", () => {
  expect(
    samSen(
      senInput(
        [
          [7480, 0],
          [7480, 2500],
        ],
        false,
      ),
    ).findings,
  ).toEqual([]);
  expect(
    samSen(
      senInput(
        [
          [7480, 0],
          [7480, 5000],
        ],
        true,
        { deaths: [2500] },
      ),
    ).findings,
  ).toEqual([]);
  expect(
    samSen(
      senInput([
        [7480, 0],
        [7495, 2500],
        [7480, 5000],
      ]),
    ).findings,
  ).toEqual([]);
});
test("Meikyo grants Sen even without combo flag and ending with seals is not waste", () => {
  expect(
    samSen(
      senInput(
        [
          [7480, 0],
          [7480, 2500],
        ],
        false,
        { effects: [effect(1233, [[0, 2500]])] },
      ),
    ).findings,
  ).toHaveLength(1);
  expect(samSen(senInput([[7480, 0]])).findings).toEqual([]);
});
