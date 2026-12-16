import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { thinAir } from "./whm";

const input = (id: number, at = 4000) =>
  jobInputOf({
    job: "WHM",
    effects: [effect(1217, [[1000, 4500]])],
    skills: skills([[id, at]], [id]),
  });
test("Thin Air on an expensive heal meets the goal", () => {
  expect(thinAir(input(125)).findings).toEqual([]);
  expect(thinAir(input(125)).goals[0]?.actual).toBe(100);
});
test("Thin Air on Glare records the cast and nominal MP opportunity", () => {
  expect(thinAir(input(25859)).findings).toEqual([
    {
      job: "WHM",
      key: "job.WHM.thinAir",
      severity: "minor",
      confidence: "estimated",
      fromMs: 1000,
      toMs: 4500,
      evidence: [4000],
      impact: 1,
      params: { savedMp: 400, target: 900, actionId: 25859 },
      source: "whm/modules/Thinair.tsx",
    },
  ]);
});
test("900 MP is the boundary; removal and cast can share a timestamp", () => {
  expect(thinAir(input(124, 4500)).findings).toEqual([]);
});
test("Thin Air ignores an expiry during death, downtime, a cut window and level sync", () => {
  for (const o of [
    { dead: [[10000, 20000]] as [number, number][] },
    { downtime: [[10000, 20000]] as [number, number][] },
    { durationMs: 12000 },
    { level: 90 },
  ]) {
    expect(
      thinAir(
        jobInputOf({
          job: "WHM",
          effects: [effect(1217, [[1000, 13000]])],
          ...o,
        }),
      ).findings,
    ).toEqual([]);
  }
});
test("a fully observed unused Thin Air expires; unknown spells give no advice", () => {
  expect(
    thinAir(
      jobInputOf({ job: "WHM", effects: [effect(1217, [[1000, 13000]])] }),
    ).findings[0]?.params["savedMp"],
  ).toBe(0);
  const r = thinAir(input(999999));
  expect(r.findings[0]?.confidence).toBe("missing");
  expect(r.goals).toEqual([]);
});

test("a Cure II covered by Freecure does not establish nominal MP saved", () => {
  const i = input(135);
  const r = thinAir({
    ...i,
    row: { ...i.row, effects: [...i.row.effects, effect(155, [[0, 4000]])] },
  });
  expect(r.findings).toEqual([]);
  expect(r.goals).toEqual([]);
});
