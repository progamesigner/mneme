import { expect, test } from "vitest";
import type { OwnCancel } from "../../report";
import { skills } from "../../rotation/test-fixtures";
import { jobInputOf } from "../fixture";
import { interrupts } from "./interrupts";

const cancel = (offsetMs: number, missedMs = 1000): OwnCancel => ({
  offsetMs,
  actionId: 24312,
  name: "注藥III",
  missedMs,
});
// A caster with a cast-time GCD, so the rule applies; the player's cancels as given.
const input = (
  job: string,
  cancels: readonly OwnCancel[],
  o: Parameters<typeof jobInputOf>[0] extends infer T ? Partial<T> : never = {},
) => {
  const base = jobInputOf({ job, ...o });
  const own = skills([[24312, 5000]], [24312]).map((s) => ({
    ...s,
    castMs: [1500],
  }));
  return {
    ...base,
    row: { ...base.row, skills: o.skills ?? own, cancels },
  };
};
const run = (i: ReturnType<typeof input>) => {
  const [m] = interrupts.modules;
  if (!m) throw new Error("no module");
  return m(i);
};

test("a caster without a cancel meets the goal and has no finding", () => {
  const r = run(input("SGE", []));
  expect(r.goals).toEqual([
    expect.objectContaining({
      job: "SGE",
      key: "common.interrupts.cancels",
      actual: 0,
      target: 1,
      unit: "count",
      higherIsBetter: false,
      confidence: "verified",
    }),
  ]);
  expect(r.findings).toEqual([]);
});

test("a job that never casts with a cast bar and never cancelled gets nothing", () => {
  const i = input("DRG", [], { skills: skills([[75, 3000]], [75]) });
  expect(run(i)).toEqual({ goals: [], findings: [] });
});

test("one cancel is allowed: the goal counts it but no finding follows (xivanalysis tiers start at 2)", () => {
  const r = run(input("SGE", [cancel(10000)]));
  expect(r.goals[0]?.actual).toBe(1);
  expect(r.findings).toEqual([]);
});

test("two cancels give a medium finding that sums the cast time lost", () => {
  const r = run(input("SCH", [cancel(10000, 800), cancel(30000, 1200)]));
  expect(r.findings).toEqual([
    {
      job: "SCH",
      key: "common.interrupts.cancelled",
      severity: "medium",
      confidence: "verified",
      fromMs: 10000,
      toMs: 30000,
      evidence: [10000, 30000],
      impact: 2000,
      params: { count: 2, missedMs: 2000 },
      source: "core/modules/AlwaysBeCasting/Interrupts.tsx",
    },
  ]);
});

test("five cancels are major (boundary 4 -> medium, 5 -> major)", () => {
  const four = [1, 2, 3, 4].map((n) => cancel(n * 1000));
  expect(run(input("BLM", four)).findings[0]?.severity).toBe("medium");
  expect(run(input("BLM", [...four, cancel(5000)])).findings[0]?.severity).toBe(
    "major",
  );
});

test("cancels while dead or in downtime are not the player's to fix", () => {
  const r = run(
    input("WHM", [cancel(10000), cancel(20000), cancel(40000), cancel(41000)], {
      dead: [[20000, 30000]],
      downtime: [[40000, 50000]],
    }),
  );
  expect(r.goals[0]?.actual).toBe(1);
  expect(r.findings).toEqual([]);
});

test("a cancel at the instant of death or downtime start is outside the active time", () => {
  const r = run(
    input("RDM", [cancel(20000), cancel(40000)], {
      dead: [[20000, 30000]],
      downtime: [[40000, 50000]],
    }),
  );
  expect(r.goals[0]?.actual).toBe(0);
});

test("jobs with their own advice use their own message key", () => {
  const two = [cancel(1000), cancel(2000)];
  expect(run(input("SAM", two)).findings[0]?.key).toBe(
    "common.interrupts.cancelledSAM",
  );
  expect(run(input("WHM", two)).findings[0]?.key).toBe(
    "common.interrupts.cancelledWHM",
  );
  expect(run(input("SGE", two)).findings[0]?.key).toBe(
    "common.interrupts.cancelledSGE",
  );
  expect(run(input("RDM", two)).findings[0]?.key).toBe(
    "common.interrupts.cancelledRDM",
  );
});

test("a cancel without a bar to pair loses no time but still counts", () => {
  const r = run(input("PCT", [cancel(1000, 0), cancel(2000, 0)]));
  expect(r.findings[0]).toMatchObject({ impact: 0, params: { missedMs: 0 } });
});
