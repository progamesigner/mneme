import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { beastGauge, surgingTempest, tincture } from "./war";

const ST = 2677;

test("Surging Tempest kept up the whole pull meets the 90% goal with no finding", () => {
  const r = surgingTempest(
    jobInputOf({ job: "WAR", effects: [effect(ST, [[5000, 120000]])] }),
  );
  // The 5 s before the first Storm's Eye is the opener allowance (3 GCDs = 7.5 s), so it is not counted.
  expect(r.goals[0]?.actual).toBeCloseTo(100);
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
      params: { uptime: 75, target: 90, drops: 1, uptimeFull: 75 },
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

test("the opener allowance stops at three GCDs: a first Storm's Eye at 12 s counts the rest", () => {
  const r = surgingTempest(
    jobInputOf({ job: "WAR", effects: [effect(ST, [[12000, 120000]])] }),
  );
  // 7.5 s forgiven; 4.5 s counted against: (120 - 7.5 - 4.5) / (120 - 7.5)
  expect(r.goals[0]?.actual).toBeCloseTo((108 / 112.5) * 100);
  expect(r.findings).toEqual([]);
});

test("the opener allowance follows the player's GCD and the full-pull number is kept", () => {
  const r = surgingTempest(
    jobInputOf({
      job: "WAR",
      gcdMs: 2000,
      effects: [
        effect(ST, [
          [6000, 40000],
          [80000, 120000],
        ]),
      ],
    }),
  );
  expect(r.goals[0]?.actual).toBeCloseTo((74 / 114) * 100);
  expect(r.findings[0]?.params).toEqual({
    uptime: 64.9,
    target: 90,
    drops: 1,
    uptimeFull: 61.7,
  });
});

test("a buff never applied is counted from the start (no allowance)", () => {
  const r = surgingTempest(jobInputOf({ job: "WAR" }));
  expect(r.goals[0]?.actual).toBe(0);
  expect(r.findings[0]).toMatchObject({
    fromMs: 0,
    toMs: 120000,
    severity: "major",
  });
});

test("Beast Gauge waste follows the xivanalysis tiers (20 minor, 50 major) as an estimate", () => {
  // Storm's Path (42) combo steps are not available without combo flags; Infuriate (52) gives 50 each.
  const two = beastGauge(
    jobInputOf({
      job: "WAR",
      skills: skills(
        [
          [52, 1000],
          [52, 3000],
          [52, 5000],
        ],
        [],
      ),
    }),
  );
  expect(two.goals[0]).toMatchObject({
    key: "job.WAR.beastGauge",
    confidence: "estimated",
    target: 0,
  });
  expect(two.findings[0]).toMatchObject({ severity: "major", impact: 50 });
  const none = beastGauge(
    jobInputOf({ job: "WAR", skills: skills([[52, 1000]], []) }),
  );
  expect(none.goals[0]?.actual).toBe(0);
  expect(none.findings).toEqual([]);
});

test("tincture is an observation only", () => {
  const r = tincture(
    jobInputOf({
      job: "WAR",
      effects: [effect(49, [[1000, 31000]]), effect(49, [[200000, 230000]])],
      durationMs: 300000,
    }),
  );
  expect(r.goals[0]).toMatchObject({
    key: "job.WAR.tincture",
    actual: 2,
    target: 2,
  });
  expect(r.findings).toEqual([]);
});
