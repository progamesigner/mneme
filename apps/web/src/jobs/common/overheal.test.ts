import { expect, test } from "vitest";
import type { HealReport } from "../../report";
import { effect } from "../../rotation/test-fixtures";
import { jobInputOf } from "../fixture";
import { healingOverheal } from "./overheal";

const heal = (actionId = 120, overheal = 40, offsetMs = 1000): HealReport => ({
  actionId,
  offsetMs,
  target: 1,
  pet: false,
  amount: 100,
  overheal,
  hpKnown: true,
});
function run(
  job: string,
  heals: readonly HealReport[],
  options: Parameters<typeof jobInputOf>[0] = { job },
) {
  const input = jobInputOf({ ...options, job });
  const row = { ...input.row, heals };
  return healingOverheal({
    ...input,
    row,
    window: { ...input.window, hot: 0, rows: [row] },
  });
}

test("GCD overheal at the 35% boundary meets the goal", () => {
  const result = run("WHM", [heal(120, 35)]);
  expect(result.goals[0]).toMatchObject({
    key: "common.overheal.gcd",
    actual: 35,
    target: 35,
    higherIsBetter: false,
    confidence: "estimated",
  });
  expect(result.findings).toEqual([]);
});

test("GCD overheal above 35% points to the actual heals, without severity tiers", () => {
  const result = run("WHM", [heal(), heal(120, 40, 3000)]);
  expect(result.findings).toEqual([
    {
      job: "WHM",
      key: "common.overheal.gcd",
      severity: "medium",
      confidence: "estimated",
      fromMs: 1000,
      toMs: 3000,
      evidence: [1000, 3000],
      impact: 0,
      params: { percent: 40, target: 35, healing: 200, overheal: 80 },
      source: "whm/modules/Overheal.tsx",
    },
  ]);
});

test.each(["WAR", "SMN", "BLU"])("%s is outside healer Overheal", (job) => {
  expect(run(job, [heal()])).toEqual({ goals: [], findings: [] });
});

test("dead time, downtime, level sync and an empty active range do not warn", () => {
  expect(run("WHM", [heal()], { job: "WHM", downtime: [[0, 2000]] })).toEqual({
    goals: [],
    findings: [],
  });
  expect(run("WHM", [heal()], { job: "WHM", dead: [[0, 2000]] })).toEqual({
    goals: [],
    findings: [],
  });
  expect(run("WHM", [heal()], { job: "WHM", level: 90 })).toEqual({
    goals: [],
    findings: [],
  });
});

test("excluded heal types stay observations and never dilute the checklist", () => {
  const result = run("WHM", [
    heal(120, 40),
    { ...heal(16531, 100), amount: 10000 },
  ]);
  expect(result.goals.find((g) => g.key.endsWith("afflatus"))).toMatchObject({
    actual: 1,
    target: 1,
  });
  expect(result.goals.find((g) => g.key.endsWith("overall"))?.actual).toBe(40);
  expect(result.findings.map((f) => f.key)).toEqual(["common.overheal.gcd"]);
});

test.each([
  ["AST", 3614, "abilities"],
  ["SGE", 24301, "abilities"],
  ["SCH", 189, "aetherflow"],
] as const)("%s checks its own healing category", (job, id, category) => {
  expect(run(job, [heal(id)]).findings[0]?.key).toBe(
    `common.overheal.${category}`,
  );
});

test("fresh shields are observations; overwriting a shield enters the checklist", () => {
  expect(run("SGE", [heal(24291, 100)]).findings).toEqual([]);
  const result = run("SGE", [heal(24291, 100)], {
    job: "SGE",
    effects: [effect(2607, [[0, 2000]])],
  });
  expect(result.findings[0]?.key).toBe("common.overheal.shieldOverwrite");
});

test("Emergency Tactics belongs to SCH GCD healing; Neutral Sect fresh shields are excluded", () => {
  expect(
    run("SCH", [heal(185)], { job: "SCH", effects: [effect(792, [[0, 1000]])] })
      .findings[0]?.key,
  ).toBe("common.overheal.gcd");
  expect(
    run("AST", [heal(3595)], {
      job: "AST",
      effects: [effect(1892, [[0, 2000]])],
    }).findings,
  ).toEqual([]);
});

test("unknown HP and unknown shield targets give missing findings without advice", () => {
  const unknown = run("WHM", [{ ...heal(), hpKnown: false }]);
  expect(unknown.findings).toEqual([
    expect.objectContaining({
      key: "common.overheal.hp",
      confidence: "missing",
      impact: 0,
    }),
  ]);
  expect(run("SCH", [{ ...heal(185), target: 0 }]).findings[0]).toMatchObject({
    key: "common.overheal.shields",
    confidence: "missing",
  });
});

test("ignored pet heals and natural regeneration never enter the checklist", () => {
  expect(run("SCH", [{ ...heal(802, 100), pet: true }])).toEqual({
    goals: [],
    findings: [],
  });
  expect(run("WHM", [heal(1302, 100)])).toEqual({ goals: [], findings: [] });
});

test("observations keep equal actual and target even for a fractional share", () => {
  const result = run("WHM", [{ ...heal(16531, 53), amount: 171 }]);
  expect(result.goals[0]?.actual).toBe(result.goals[0]?.target);
  expect(result.findings).toEqual([]);
});

test("HoT amounts remain unattributed and give no recommendation", () => {
  const input = jobInputOf({ job: "WHM" });
  const result = healingOverheal({
    ...input,
    window: { ...input.window, hot: 1 },
  });
  expect(result.goals).toEqual([]);
  expect(result.findings).toEqual([
    expect.objectContaining({
      key: "common.overheal.periodic",
      confidence: "missing",
      fromMs: 0,
      toMs: 120000,
      evidence: [],
      impact: 0,
    }),
  ]);
});

test("unknown HP never becomes a healthy zero-overheal goal", () => {
  const result = run("WHM", [
    { ...heal(120, 0, 3000), hpKnown: false },
    { ...heal(3570, 0, 1000), hpKnown: false },
  ]);
  expect(result.goals.every((g) => g.confidence === "missing")).toBe(true);
  expect(result.findings[0]).toMatchObject({
    fromMs: 1000,
    toMs: 3000,
    evidence: [1000, 3000],
  });
});
