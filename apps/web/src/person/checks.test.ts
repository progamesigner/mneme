import { expect, test } from "vitest";
import type { Finding, Goal } from "../jobs/finding";
import type { PersonalAnalysis } from "../personal";
import { jobChecks } from "./checks";

const goal = (key: string, actual: number, target: number, more = {}) =>
  ({
    job: "PLD",
    key,
    actual,
    target,
    unit: "percent",
    higherIsBetter: true,
    confidence: "verified",
    source: "",
    ...more,
  }) as Goal;
const finding = (key: string, fromMs: number, more = {}) =>
  ({
    job: "PLD",
    key,
    severity: "medium",
    confidence: "verified",
    fromMs,
    toMs: fromMs + 1000,
    evidence: [],
    impact: 0,
    params: {},
    source: "",
    ...more,
  }) as Finding;
const analysis = (more: Partial<Record<keyof PersonalAnalysis, unknown>>) =>
  ({
    idle: undefined,
    burst: undefined,
    advice: [],
    job: { goals: [], findings: [] },
    jobVerified: ["a", "b"],
    ...more,
  }) as unknown as PersonalAnalysis;

test("a goal and its findings make one card, with a time for each finding", () => {
  const { todo, passed } = jobChecks(
    analysis({
      job: {
        goals: [goal("a", 80, 95), goal("b", 99, 95), goal("x.tincture", 1, 1)],
        findings: [finding("a", 9000), finding("a", 2000), finding("c", 5000)],
      },
    }),
  );
  expect(todo.map((c) => [c.key, c.occurrences.map((o) => o.fromMs)])).toEqual([
    ["a", [9000, 2000]],
    ["c", [5000]],
  ]);
  expect(todo[0]?.goal?.actual).toBe(80);
  expect(todo[1]?.goal).toBeUndefined();
  // Only "a" and "b" were checked against real logs.
  expect(todo.map((c) => c.unverified)).toEqual([false, true]);
  expect(passed.map((p) => [p.goal.key, p.observed])).toEqual([
    ["b", false],
    ["x.tincture", true],
  ]);
});

test("the most severe card comes first; missing data makes a card with no times", () => {
  const { todo } = jobChecks(
    analysis({
      job: {
        goals: [goal("m", 0, 95, { confidence: "missing" })],
        findings: [
          finding("minor", 1000, { severity: "minor" }),
          finding("major", 3000, {
            severity: "major",
            confidence: "estimated",
          }),
        ],
      },
    }),
  );
  expect(todo.map((c) => [c.key, c.severity])).toEqual([
    ["major", "major"],
    ["m", "medium"],
    ["minor", "minor"],
  ]);
  expect(todo[0]?.estimated).toBe(true);
  expect([todo[1]?.missing, todo[1]?.occurrences]).toEqual([true, []]);
});

test("missed party burst windows and GCD gaps are cards of their own, each gap a time", () => {
  const { todo } = jobChecks(
    analysis({
      burst: {
        statuses: [
          { windows: 4, missed: [{ fromMs: 398000, toMs: 418000, names: [] }] },
        ],
        potions: [],
        skipped: 0,
      },
      idle: {
        idleMs: 19000,
        gaps: [
          { offsetMs: 161000, idleMs: 7800, long: false },
          { offsetMs: 300000, idleMs: 2600, long: false },
        ],
      },
      job: undefined,
    }),
  );
  expect(todo.map((c) => c.kind)).toEqual(["burst", "idle"]);
  expect(todo[0]?.burst).toEqual({ hit: 3, total: 4 });
  expect(todo[1]?.occurrences).toEqual([
    { fromMs: 161000, toMs: 168800 },
    { fromMs: 300000, toMs: 302600 },
  ]);
});

test("combo mistakes make one card with a time for each", () => {
  const { todo } = jobChecks(
    analysis({
      job: undefined,
      combos: [
        { at: 4000, type: "broken", actionId: 1, chain: [] },
        { at: 30000, type: "broken", actionId: 1, chain: [] },
      ],
    }),
  );
  expect(todo.map((c) => [c.kind, c.occurrences])).toEqual([
    [
      "combo",
      [
        { fromMs: 0, toMs: 6500, atMs: 4000 },
        { fromMs: 20000, toMs: 32500, atMs: 30000 },
      ],
    ],
  ]);
});

test("a clean pull has no cards", () => {
  expect(jobChecks(analysis({ job: undefined })).todo).toEqual([]);
});

test("a party buff window missed by two burst statuses gives the card one time, not two", () => {
  const status = (missed: [number, number][]) => ({
    windows: 2,
    missed: missed.map(([fromMs, toMs]) => ({ fromMs, toMs, names: [] })),
  });
  const { todo } = jobChecks(
    analysis({
      job: undefined,
      burst: {
        statuses: [
          status([[6000, 26000]]),
          status([[30000, 50000]]),
          status([[30000, 50000]]),
        ],
      },
    }),
  );
  expect(todo[0]?.occurrences).toEqual([
    { fromMs: 6000, toMs: 26000 },
    { fromMs: 30000, toMs: 50000 },
  ]);
});
