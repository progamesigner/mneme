import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { vprBuffs, vprTail, vprVices } from "./vpr";

test.each([3668, 3669])(
  "VPR buff %i uses active time and 95% boundary",
  (id) => {
    const run = (spans: [number, number][], extra = {}) =>
      vprBuffs(
        jobInputOf({
          job: "VPR",
          durationMs: 100000,
          effects: [
            effect(3668, [[0, 100000]]),
            effect(3669, [[0, 100000]]),
          ].map((e) => (e.effectId === id ? effect(id, spans) : e)),
          ...extra,
        }),
      );
    expect(run([[0, 100000]]).findings).toEqual([]);
    expect(run([[0, 50000]]).findings[0]).toMatchObject({
      key: id === 3668 ? "job.VPR.huntersInstinct" : "job.VPR.swiftscaled",
      confidence: "verified",
      fromMs: 50000,
      toMs: 100000,
      evidence: [],
      impact: 50000,
      params: { uptime: 50, target: 95, drops: 1, uptimeFull: 50 },
    });
    expect(run([[0, 50000]], { downtime: [[50000, 100000]] }).findings).toEqual(
      [],
    );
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
    expect(run([], { level: 69 }).goals).toEqual([]);
  },
);
const input = (casts: [number, number][], extra = {}) =>
  jobInputOf({
    job: "VPR",
    durationMs: 30000,
    skills: skills(
      casts,
      casts
        .filter(
          (c) =>
            ![
              34634, 34635, 34636, 34637, 34638, 34639, 34640, 34641, 34642,
              34643,
            ].includes(c[0]),
        )
        .map((c) => c[0]),
    ),
    ...extra,
  });
test("Serpent's Tail matches each grant to its own follow-up", () => {
  expect(
    vprTail(
      input([
        [34612, 0],
        [34634, 500],
        [34627, 2500],
        [34640, 3000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    vprTail(
      input([
        [34612, 0],
        [34606, 2500],
      ]),
    ).findings,
  ).toEqual([
    {
      job: "VPR",
      key: "job.VPR.tail34634",
      severity: "medium",
      confidence: "verified",
      fromMs: 0,
      toMs: 2500,
      evidence: [0, 2500],
      impact: 1,
      params: { action: 34634, missed: 1 },
      source: "vpr/modules/SerpentsTail.tsx",
    },
  ]);
});
test("Tail cutoffs, death, downtime and level sync do not warn", () => {
  for (const extra of [
    { durationMs: 1000 },
    { deaths: [1000], dead: [[1000, 30000]] },
    { downtime: [[1000, 30000]] },
    { level: 90 },
  ])
    expect(vprTail(input([[34612, 0]], extra)).findings).toEqual([]);
  expect(vprTail(input([[34612, 29000]])).goals).toEqual([]);
  expect(
    vprTail(
      input([
        [34612, 0],
        [34634, 2500],
      ]),
    ).findings,
  ).toEqual([]);
});
test("Vices checks coils and each pair of bites", () => {
  expect(
    vprVices(
      input([
        [34620, 0],
        [34621, 2500],
        [34636, 3000],
        [34637, 3500],
        [34622, 5000],
        [34636, 5500],
        [34637, 6000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    vprVices(
      input([
        [34620, 0],
        [34606, 2500],
      ]),
    ).findings,
  ).toHaveLength(2);
  expect(
    vprVices(
      input([
        [34621, 0],
        [34636, 500],
        [34606, 2500],
      ]),
    ).findings,
  ).toEqual([
    expect.objectContaining({
      key: "job.VPR.vice34637",
      fromMs: 0,
      toMs: 2500,
      impact: 1,
      params: { action: 34637, missed: 1 },
    }),
  ]);
});
test("Vices ignores interrupted and truncated opportunities", () => {
  expect(vprVices(input([[34620, 29000]])).goals).toEqual([]);
  expect(
    vprVices(input([[34620, 0]], { downtime: [[2500, 30000]] })).findings,
  ).toEqual([]);
  expect(
    vprVices(input([[34620, 0]], { deaths: [1000], dead: [[1000, 30000]] }))
      .findings,
  ).toEqual([]);
  expect(vprVices(input([[34620, 0]], { level: 90 })).goals).toEqual([]);
});

test.each([
  [34610, 34634],
  [34611, 34634],
  [34613, 34634],
  [34618, 34635],
  [34619, 34635],
  [34627, 34640],
  [34628, 34641],
  [34629, 34642],
  [34630, 34643],
])("Tail grant %i must consume its own follow-up %i", (grant, follow) => {
  expect(
    vprTail(
      input([
        [grant, 0],
        [follow, 500],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    vprTail(
      input([
        [grant, 0],
        [34606, 2500],
      ]),
    ).findings[0],
  ).toMatchObject({
    key: `job.VPR.tail${follow}`,
    fromMs: 0,
    toMs: 2500,
    evidence: [0, 2500],
    impact: 1,
  });
});
test("Vicepit has both dens and both threshes; bites cannot substitute for threshes", () => {
  expect(
    vprVices(
      input([
        [34623, 0],
        [34624, 2500],
        [34638, 3000],
        [34639, 3500],
        [34625, 5000],
        [34638, 5500],
        [34639, 6000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    vprVices(
      input([
        [34624, 0],
        [34636, 500],
        [34637, 1000],
        [34606, 2500],
      ]),
    ).findings.map((f) => f.key),
  ).toEqual(["job.VPR.vice34638", "job.VPR.vice34639"]);
});
test("extra uses from another opportunity cannot repay an earlier missed Tail", () => {
  const r = vprTail(
    input([
      [34612, 0],
      [34606, 2500],
      [34612, 5000],
      [34634, 5500],
      [34634, 6000],
    ]),
  );
  expect(r.goals[0]).toMatchObject({ actual: 1, target: 2 });
  expect(r.findings).toHaveLength(1);
});
