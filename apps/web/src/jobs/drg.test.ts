import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { lifeSurge, powerSurge } from "./drg";
import { jobInputOf } from "./fixture";

const LS = 116;
const PS = 2720;
const FULL_THRUST = 84;
const TRUE_THRUST = 75;
const DISEMBOWEL = 87;
const COT = 16477;
const GCDS = [FULL_THRUST, TRUE_THRUST, DISEMBOWEL, COT];

test("Power Surge kept up meets the 95% goal with no finding", () => {
  const r = powerSurge(
    jobInputOf({ job: "DRG", effects: [effect(PS, [[1000, 120000]])] }),
  );
  expect(r.goals[0]?.key).toBe("job.DRG.powerSurge");
  expect(r.goals[0]?.target).toBe(95);
  expect(r.findings).toEqual([]);
});

test("a Power Surge gap is a finding; downtime and death do not count", () => {
  const gap = powerSurge(
    jobInputOf({
      job: "DRG",
      effects: [
        effect(PS, [
          [0, 50000],
          [80000, 120000],
        ]),
      ],
    }),
  );
  expect(gap.findings[0]).toEqual(
    expect.objectContaining({
      key: "job.DRG.powerSurge",
      severity: "major",
      fromMs: 50000,
      toMs: 80000,
    }),
  );
  const excused = powerSurge(
    jobInputOf({
      job: "DRG",
      effects: [
        effect(PS, [
          [0, 50000],
          [80000, 120000],
        ]),
      ],
      downtime: [[50000, 70000]],
      dead: [[70000, 80000]],
    }),
  );
  expect(excused.findings).toEqual([]);
});

test("Life Surge on Full Thrust is fine", () => {
  const r = lifeSurge(
    jobInputOf({
      job: "DRG",
      effects: [effect(LS, [[10000, 15000]])],
      skills: skills(
        [
          [83, 9800],
          [FULL_THRUST, 11000],
        ],
        GCDS,
      ),
    }),
  );
  expect(r.findings).toEqual([]);
  expect(r.goals[0]?.actual).toBe(0);
});

test("Life Surge on True Thrust or Disembowel is a bad use, counted per cast", () => {
  const r = lifeSurge(
    jobInputOf({
      job: "DRG",
      effects: [
        effect(LS, [
          [10000, 15000],
          [60000, 62500],
        ]),
      ],
      skills: skills(
        [
          [TRUE_THRUST, 11000],
          [DISEMBOWEL, 61000],
          [FULL_THRUST, 80000],
        ],
        GCDS,
      ),
    }),
  );
  expect(r.goals[0]?.actual).toBe(2);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.DRG.lifeSurge",
      severity: "medium",
      confidence: "verified",
      fromMs: 11000,
      toMs: 61000,
      evidence: [11000, 61000],
      impact: 2,
      params: { bad: 2 },
    }),
  ]);
});

test("Coerthan Torment under Life Surge needs three targets", () => {
  const run = (n: number) => {
    const s = skills([[COT, 11000]], GCDS).map((row) => ({
      ...row,
      enemies: [Array.from({ length: n }, (_, i) => `4000000${i}`)],
    }));
    return lifeSurge(
      jobInputOf({
        job: "DRG",
        effects: [effect(LS, [[10000, 15000]])],
        skills: s,
      }),
    );
  };
  expect(run(2).goals[0]?.actual).toBe(1);
  expect(run(3).goals[0]?.actual).toBe(0);
  // A cast that hit nobody has no damage event in xivanalysis.
  expect(run(0).goals[0]?.actual).toBe(0);
});

test("four bad Life Surges are major; casts outside the status are ignored", () => {
  const times = [11000, 21000, 31000, 41000];
  const r = lifeSurge(
    jobInputOf({
      job: "DRG",
      effects: [
        effect(
          LS,
          times.map((t) => [t - 1000, t + 500]),
        ),
      ],
      skills: skills(
        [
          ...times.map((t) => [TRUE_THRUST, t] as [number, number]),
          [DISEMBOWEL, 90000],
        ],
        GCDS,
      ),
    }),
  );
  expect(r.findings[0]?.severity).toBe("major");
  expect(r.findings[0]?.impact).toBe(4);
});
