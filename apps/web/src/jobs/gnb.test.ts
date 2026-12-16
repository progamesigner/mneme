import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { ammo, gnashingFang, lionHeart, tincture } from "./gnb";

const GF = 16146,
  SC = 16147,
  WT = 16150,
  JR = 16156,
  AT = 16157,
  EG = 16158;
const RB = 36937,
  NB = 36938,
  LH = 36939,
  KEEN = 16137;
const GCDS = [GF, SC, WT, KEEN, RB, NB, LH];
const run = (
  m: typeof gnashingFang,
  casts: [number, number][],
  o: Parameters<typeof jobInputOf>[0] = { job: "GNB" },
) => m(jobInputOf({ ...o, job: "GNB", skills: skills(casts, GCDS) }));
const full = (t: number): [number, number][] => [
  [GF, t],
  [JR, t + 700],
  [SC, t + 2500],
  [AT, t + 3200],
  [WT, t + 5000],
  [EG, t + 5700],
];

test("a full Gnashing Fang chain is proper", () => {
  const r = run(gnashingFang, [...full(10000), [KEEN, 17000]]);
  expect(r.goals[0]).toMatchObject({
    key: "job.GNB.gnashingFang",
    actual: 100,
    target: 100,
  });
  expect(r.findings).toEqual([]);
});

test("a chain cut by a combo starter is a major finding when a GCD step is missing", () => {
  const r = run(gnashingFang, [
    [GF, 10000],
    [JR, 10700],
    [KEEN, 12500],
    ...full(30000),
  ]);
  expect(r.goals[0]?.actual).toBe(50);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.GNB.gnashingFang",
      severity: "major",
      fromMs: 10000,
      toMs: 12500,
      impact: 4,
      evidence: [10000],
      params: { hits: 2, expected: 6, missingGcd: 2 },
    }),
  ]);
});

test("only a missing continuation is medium", () => {
  const r = run(gnashingFang, [
    [GF, 10000],
    [JR, 10700],
    [SC, 12500],
    [AT, 13200],
    [WT, 15000],
    [KEEN, 17500],
  ]);
  expect(r.findings[0]).toMatchObject({
    severity: "medium",
    impact: 1,
    params: { hits: 5, missingGcd: 0 },
  });
});

test("a chain still open when the pull ends, or cut by a death, is not counted", () => {
  const open = run(gnashingFang, [
    [GF, 118000],
    [JR, 118700],
  ]);
  expect(open.goals).toEqual([]);
  const died = run(
    gnashingFang,
    [
      [GF, 10000],
      [KEEN, 30000],
    ],
    { job: "GNB", deaths: [12000], dead: [[12000, 25000]] },
  );
  expect(died.goals).toEqual([]);
  expect(died.findings).toEqual([]);
});

test("a second Gnashing Fang restarts: the first, short chain counts", () => {
  const r = run(gnashingFang, [[GF, 10000], ...full(60000)]);
  expect(r.findings).toHaveLength(1);
  expect(r.findings[0]).toMatchObject({ fromMs: 10000, toMs: 60000 });
});

test("Reign of Beasts, Noble Blood, Lion Heart in a row is proper; a missing Lion Heart is major", () => {
  const ok = run(lionHeart, [
    [RB, 10000],
    [NB, 12500],
    [LH, 15000],
  ]);
  expect(ok.goals[0]).toMatchObject({ key: "job.GNB.lionHeart", actual: 100 });
  const bad = run(lionHeart, [
    [RB, 10000],
    [NB, 12500],
    [KEEN, 15000],
  ]);
  expect(bad.findings).toEqual([
    expect.objectContaining({
      severity: "major",
      impact: 1,
      params: { hits: 2, expected: 3, missingGcd: 1 },
    }),
  ]);
});

test("a Gnashing Fang action breaks the Lion Heart chain", () => {
  const r = run(lionHeart, [
    [RB, 10000],
    [GF, 12500],
  ]);
  expect(r.findings[0]).toMatchObject({ fromMs: 10000, toMs: 12500 });
});

test("cartridge waste: Bloodfest (3) twice caps the gauge, 3 lost is major", () => {
  const r = ammo(
    jobInputOf({
      job: "GNB",
      skills: skills(
        [
          [16164, 1000],
          [16164, 4000],
        ],
        [],
      ),
    }),
  );
  expect(r.goals[0]).toMatchObject({
    key: "job.GNB.ammo",
    actual: 3,
    confidence: "estimated",
  });
  expect(r.findings[0]).toMatchObject({ severity: "major", impact: 3 });
  expect(
    ammo(jobInputOf({ job: "GNB", skills: skills([[16164, 1000]], []) }))
      .findings,
  ).toEqual([]);
});

test("tincture is an observation only", () => {
  const r = tincture(
    jobInputOf({ job: "GNB", effects: [effect(49, [[800, 30800]])] }),
  );
  expect(r.goals[0]).toMatchObject({
    key: "job.GNB.tincture",
    actual: 1,
    target: 1,
  });
});
