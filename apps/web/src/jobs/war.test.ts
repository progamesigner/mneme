import { expect, test } from "vitest";
import { effect } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { surgingTempest } from "./war";

const ST = 2677;

test("Surging Tempest kept up the whole pull meets the 90% goal with no finding", () => {
  const r = surgingTempest(
    jobInputOf({ job: "WAR", effects: [effect(ST, [[5000, 120000]])] }),
  );
  expect(r.goals[0]?.actual).toBeCloseTo((115 / 120) * 100);
  expect(r.goals[0]?.target).toBe(90);
  expect(r.findings).toEqual([]);
});

test("a long drop gives a finding at the longest uncovered active stretch", () => {
  const r = surgingTempest(
    jobInputOf({
      job: "WAR",
      effects: [
        effect(ST, [
          [0, 40000],
          [70000, 120000],
        ]),
      ],
    }),
  );
  expect(r.goals[0]?.actual).toBeCloseTo(75);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.WAR.surgingTempest",
      severity: "major",
      fromMs: 40000,
      toMs: 70000,
      impact: 30000,
      params: { uptime: 75, target: 90, drops: 1 },
    }),
  ]);
});

test("time without the buff in downtime or while dead does not count against it", () => {
  const r = surgingTempest(
    jobInputOf({
      job: "WAR",
      effects: [
        effect(ST, [
          [0, 40000],
          [75000, 120000],
        ]),
      ],
      downtime: [[40000, 70000]],
      dead: [[70000, 75000]],
    }),
  );
  expect(r.goals[0]?.actual).toBeCloseTo(100);
  expect(r.findings).toEqual([]);
});
