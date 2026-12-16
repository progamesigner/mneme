import { expect, test } from "vitest";
import type { Goal } from "./finding";
import { goalState, messageParams } from "./view";

test("message params: skill ids become names, ms become seconds, other numbers keep one decimal", () => {
  const skill = (id: number) => `skill ${id}`;
  expect(
    messageParams(
      {
        actionId: 7434,
        action: 34634,
        heldMs: 12345,
        uptime: 88.64,
        count: 3,
        reason: "x",
      },
      skill,
    ),
  ).toEqual({
    actionId: "skill 7434",
    action: "skill 34634",
    heldMs: 12.3,
    uptime: 88.6,
    count: 3,
    reason: "x",
  });
});

const goal = (o: Partial<Goal>): Goal => ({
  job: "WAR",
  key: "job.WAR.x",
  actual: 0,
  target: 0,
  unit: "percent",
  higherIsBetter: true,
  confidence: "verified",
  source: "",
  ...o,
});

test("a goal is met, unmet or only observed (potions)", () => {
  expect(goalState(goal({ actual: 90, target: 90 }))).toBe("met");
  expect(goalState(goal({ actual: 89.9, target: 90 }))).toBe("unmet");
  expect(goalState(goal({ actual: 2, target: 0, higherIsBetter: false }))).toBe(
    "unmet",
  );
  expect(goalState(goal({ actual: 0, target: 0, higherIsBetter: false }))).toBe(
    "met",
  );
  expect(
    goalState(
      goal({ key: "job.WAR.tincture", actual: 1, target: 1, unit: "count" }),
    ),
  ).toBe("observed");
});
