import { expect, test } from "vitest";
import { effect } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { kardia } from "./sge";

test("ACT Kardia 2604 is on the sage; Kardion 2605 is on the recipient", () => {
  expect(
    kardia(jobInputOf({ job: "SGE", effects: [effect(2604, [[0, 120000]])] }))
      .findings,
  ).toEqual([]);
  expect(
    kardia(jobInputOf({ job: "SGE", effects: [effect(2605, [[0, 120000]])] }))
      .goals[0]?.actual,
  ).toBe(0);
});
test("Kardia points to the longest actionable drop", () => {
  expect(
    kardia(jobInputOf({ job: "SGE", effects: [effect(2604, [[0, 60000]])] }))
      .findings,
  ).toEqual([
    {
      job: "SGE",
      key: "job.SGE.kardia",
      severity: "major",
      confidence: "verified",
      fromMs: 60000,
      toMs: 120000,
      evidence: [],
      impact: 60000,
      params: { uptime: 50, target: 100, drops: 1 },
      source: "sge/modules/Kardia.tsx",
    },
  ]);
});
test("dead and downtime do not lower Kardia uptime", () => {
  const r = kardia(
    jobInputOf({
      job: "SGE",
      effects: [effect(2604, [[0, 60000]])],
      dead: [[60000, 90000]],
      downtime: [[90000, 120000]],
    }),
  );
  expect(r.goals[0]?.actual).toBe(100);
  expect(r.findings).toEqual([]);
});
test("a drop shorter than a GCD, fully inactive pull and synced levels do not warn", () => {
  expect(
    kardia(jobInputOf({ job: "SGE", effects: [effect(2604, [[0, 117501]])] }))
      .findings,
  ).toEqual([]);
  expect(
    kardia(jobInputOf({ job: "SGE", effects: [effect(2604, [[0, 117500]])] }))
      .findings,
  ).toHaveLength(1);
  expect(
    kardia(jobInputOf({ job: "SGE", dead: [[0, 120000]] })).findings,
  ).toEqual([]);
  expect(kardia(jobInputOf({ job: "SGE", level: 50 })).goals).toEqual([]);
});

test("a lingering self flag does not cover a proven interval without a Kardia target", () => {
  const event = (
    kind: "add" | "remove",
    at: number,
    targetId = "10000002",
  ) => ({
    kind,
    at,
    targetId,
    effectId: 2605,
    self: false,
    durationMs: 60000,
    count: 0,
  });
  const r = kardia(
    jobInputOf({
      job: "SGE",
      effects: [effect(2604, [[0, 120000]])],
      statusEvents: [event("add", 1000), event("remove", 60000)],
    }),
  );
  expect(r.goals[0]?.actual).toBe(50);
  expect(r.findings[0]).toMatchObject({ fromMs: 60000, toMs: 120000 });
  expect(
    kardia(
      jobInputOf({
        job: "SGE",
        effects: [effect(2604, [[0, 120000]])],
        statusEvents: [
          event("add", 1000),
          event("add", 60000, "10000003"),
          event("remove", 60000),
        ],
      }),
    ).findings,
  ).toEqual([]);
});
