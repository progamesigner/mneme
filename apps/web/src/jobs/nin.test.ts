import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { kassatsu, kunaisBane, NIN, ninjutsu, raiju } from "./nin";

const KB = 36958;
const KASSATSU = 497;
const FUMA = 2265;
const RAITON = 2267;
const HYOTON = 2268;
const HUTON = 2269;
const DOTON = 2270;
const SUITON = 2271;
const RABBIT = 2272;
const HYOSHO = 16492;
const GOKA = 16491;
const GCDS = [FUMA, RAITON, HYOTON, HUTON, DOTON, SUITON, RABBIT, HYOSHO, GOKA];
const RAIJU_READY = 2690;

const cast = (ids: [number, number][], gcds = GCDS) => skills(ids, gcds);

test("Kunai's Bane on cooldown has no finding", () => {
  const r = kunaisBane(
    jobInputOf({
      job: "NIN",
      durationMs: 150000,
      skills: cast([
        [KB, 10000],
        [KB, 70000],
        [KB, 130000],
      ]),
    }),
  );
  expect(r.goals[0]).toEqual(
    expect.objectContaining({
      key: "job.NIN.kunaisBane",
      actual: 3,
      target: 3,
    }),
  );
  expect(r.findings).toEqual([]);
});

test("holding Kunai's Bane for a minute loses casts", () => {
  const r = kunaisBane(
    jobInputOf({
      job: "NIN",
      durationMs: 200000,
      skills: cast([
        [KB, 10000],
        [KB, 130000],
      ]),
    }),
  );
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.NIN.kunaisBane",
      severity: "major",
      fromMs: 70000,
      toMs: 130000,
      evidence: [130000],
      impact: 2,
      params: { lostSeconds: 60, lostCasts: 2 },
    }),
  ]);
  expect(r.goals[0]?.actual).toBe(2);
  expect(r.goals[0]?.target).toBe(4);
});

test("one lost cast is medium", () => {
  const r = kunaisBane(
    jobInputOf({
      job: "NIN",
      durationMs: 200000,
      skills: cast([
        [KB, 10000],
        [KB, 70000],
        [KB, 130000],
        [KB, 190000],
      ]),
    }),
  );
  expect(r.findings).toEqual([]);
  const slow = kunaisBane(
    jobInputOf({
      job: "NIN",
      durationMs: 200000,
      skills: cast([
        [KB, 10000],
        [KB, 100000],
      ]),
    }),
  );
  // 30 s late, then 100 s left: floor((30 + 100) / 60) = 2.
  expect(slow.findings[0]?.severity).toBe("major");
  const one = kunaisBane(
    jobInputOf({
      job: "NIN",
      durationMs: 160000,
      skills: cast([
        [KB, 10000],
        [KB, 100000],
      ]),
    }),
  );
  // 30 s late, 60 s left: floor(90 / 60) = 1.
  expect(one.findings[0]).toEqual(
    expect.objectContaining({ severity: "medium", impact: 1 }),
  );
});

test("time in downtime or dead before a late Kunai's Bane is not held time", () => {
  const r = kunaisBane(
    jobInputOf({
      job: "NIN",
      durationMs: 150000,
      downtime: [[70000, 100000]],
      dead: [[100000, 130000]],
      skills: cast([
        [KB, 10000],
        [KB, 130000],
      ]),
    }),
  );
  expect(r.findings).toEqual([]);
});

test("no Kunai's Bane in a long pull is major; a short pull is not judged", () => {
  const none = kunaisBane(jobInputOf({ job: "NIN", durationMs: 120000 }));
  expect(none.findings).toEqual([
    expect.objectContaining({
      key: "job.NIN.kunaisBaneNone",
      severity: "major",
      confidence: "verified",
    }),
  ]);
  expect(kunaisBane(jobInputOf({ job: "NIN", durationMs: 20000 }))).toEqual({
    goals: [],
    findings: [],
  });
});

const under = (spans: [number, number][], casts: [number, number][], o = {}) =>
  jobInputOf({
    job: "NIN",
    effects: [effect(KASSATSU, spans)],
    skills: cast(casts),
    ...o,
  });

test("Hyosho Ranryu under Kassatsu is correct", () => {
  const r = kassatsu(under([[10000, 25000]], [[HYOSHO, 12000]]));
  expect(r.findings).toEqual([]);
});

test("Kassatsu that runs out unused is a major finding", () => {
  const r = kassatsu(under([[10000, 25000]], []));
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.NIN.kassatsuWaste",
      severity: "major",
      fromMs: 10000,
      toMs: 25000,
      evidence: [10000],
      params: { wasted: 1 },
    }),
  ]);
});

test("a Kassatsu cut off by the pull's end or a death is not wasted", () => {
  expect(
    kassatsu(under([[110000, 120000]], [], { durationMs: 120000 })).findings,
  ).toEqual([]);
  expect(
    kassatsu(under([[10000, 15000]], [], { dead: [[15000, 40000]] })).findings,
  ).toEqual([]);
});

test("the wrong ninjutsu under Kassatsu is reported by kind", () => {
  const r = kassatsu(
    under(
      [
        [10000, 25000],
        [100000, 115000],
      ],
      [
        [RAITON, 12000],
        [HUTON, 102000],
      ],
    ),
  );
  expect(r.findings.map((f) => [f.key, f.severity, f.params])).toEqual([
    ["job.NIN.kassatsuHuton", "major", { count: 1 }],
    ["job.NIN.kassatsuDamage", "major", { count: 1 }],
  ]);
  const suiton = kassatsu(under([[10000, 25000]], [[SUITON, 12000]]));
  expect(suiton.findings[0]).toEqual(
    expect.objectContaining({
      key: "job.NIN.kassatsuSuiton",
      severity: "medium",
    }),
  );
  expect(NIN.verified).not.toContain("job.NIN.kassatsuSuiton");
});

test("one Rabbit Medium under Kassatsu produces two independently checked findings", () => {
  const input = under([[10000, 25000]], [[RABBIT, 12000]]);
  const keys = [...kassatsu(input).findings, ...ninjutsu(input).findings].map(
    (f) => f.key,
  );
  expect(keys).toEqual(["job.NIN.kassatsuRabbit", "job.NIN.rabbit"]);
  expect(NIN.verified).toEqual(expect.arrayContaining(keys));
});

test("ninjutsu outside Kassatsu is not a Kassatsu finding", () => {
  const r = kassatsu(
    under(
      [[10000, 25000]],
      [
        [RAITON, 40000],
        [HYOSHO, 12000],
      ],
    ),
  );
  expect(r.findings).toEqual([]);
});

test("Hyoton counts: one minor, two medium", () => {
  const one = ninjutsu(
    jobInputOf({ job: "NIN", skills: cast([[HYOTON, 10000]]) }),
  );
  expect(one.findings).toEqual([
    expect.objectContaining({
      key: "job.NIN.hyoton",
      severity: "minor",
      evidence: [10000],
      params: { count: 1 },
    }),
  ]);
  const two = ninjutsu(
    jobInputOf({
      job: "NIN",
      skills: cast([
        [HYOTON, 10000],
        [HYOTON, 50000],
      ]),
    }),
  );
  expect(two.findings[0]?.severity).toBe("medium");
});

test("Rabbit Medium: one or two medium, three major", () => {
  const r = (n: number) =>
    ninjutsu(
      jobInputOf({
        job: "NIN",
        skills: cast(
          Array.from(
            { length: n },
            (_, i) => [RABBIT, 10000 + i * 5000] as [number, number],
          ),
        ),
      }),
    ).findings.find((f) => f.key === "job.NIN.rabbit")?.severity;
  expect(r(0)).toBeUndefined();
  expect(r(2)).toBe("medium");
  expect(r(3)).toBe("major");
});

test("Doton is reported as missing data: ticks are not in the log reader", () => {
  const r = ninjutsu(
    jobInputOf({ job: "NIN", skills: cast([[DOTON, 10000]]) }),
  );
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.NIN.doton",
      confidence: "missing",
      severity: "minor",
      impact: 0,
      params: { casts: 1, missing: "dotonTicks" },
    }),
  ]);
  expect(
    ninjutsu(jobInputOf({ job: "NIN", skills: cast([[RAITON, 10000]]) }))
      .findings,
  ).toEqual([]);
});

const status = (
  kind: "add" | "remove",
  at: number,
  count = 1,
  self = true,
): OwnStatus => ({
  kind,
  effectId: RAIJU_READY,
  self,
  targetId: "10000001",
  at,
  durationMs: 30000,
  count,
});
const SPINNING = 2240;
const AEOLIAN = 2255;
const FORKED = 25777;

test("Raiju used before another melee GCD drops nothing", () => {
  const r = raiju(
    jobInputOf({
      job: "NIN",
      skills: cast(
        [
          [FORKED, 11000],
          [AEOLIAN, 14000],
        ],
        [FORKED, AEOLIAN],
      ),
      statusEvents: [status("add", 10000), status("remove", 11200)],
    }),
  );
  expect(r.findings).toEqual([]);
});

test("a melee GCD with Raiju stacks up drops them", () => {
  const r = raiju(
    jobInputOf({
      job: "NIN",
      skills: cast([[SPINNING, 12000]], [SPINNING]),
      statusEvents: [status("add", 10000, 2), status("remove", 12200)],
    }),
  );
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.NIN.raiju",
      severity: "major",
      fromMs: 12000,
      toMs: 12000,
      evidence: [12000],
      impact: 2,
      params: { dropped: 2 },
    }),
  ]);
});

test("a stack count that fell before the GCD is the count dropped; none left drops nothing", () => {
  const r = raiju(
    jobInputOf({
      job: "NIN",
      skills: cast(
        [
          [FORKED, 11000],
          [SPINNING, 14000],
        ],
        [FORKED, SPINNING],
      ),
      statusEvents: [
        status("add", 10000, 2),
        status("add", 11200, 1),
        status("remove", 14200),
      ],
    }),
  );
  expect(r.findings[0]?.params).toEqual({ dropped: 1 });
  const none = raiju(
    jobInputOf({
      job: "NIN",
      skills: cast([[SPINNING, 12000]], [SPINNING]),
      statusEvents: [status("add", 10000), status("remove", 11000)],
    }),
  );
  expect(none.findings).toEqual([]);
});

test("Raiju stacks on other targets are ignored", () => {
  const r = raiju(
    jobInputOf({
      job: "NIN",
      skills: cast([[SPINNING, 12000]], [SPINNING]),
      statusEvents: [status("add", 10000, 1, false)],
    }),
  );
  expect(r.findings).toEqual([]);
});
