import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import {
  droppedDefensives,
  earthlyStar,
  helios,
  macrocosmos,
  synastry,
} from "./ast";
import { jobInputOf } from "./fixture";

const ctx = (casts: [number, number][], pet: number[] = []) =>
  jobInputOf({
    job: "AST",
    skills: skills(casts, [3594, 3610, 3600, 3601, 37030, 25874], pet),
  });
test("ripe Earthly Star is fine; early explosion has exact evidence", () => {
  expect(
    earthlyStar(
      ctx(
        [
          [7439, 0],
          [7441, 10000],
          [7439, 60000],
          [7441, 70000],
        ],
        [7441],
      ),
    ).findings,
  ).toEqual([]);
  expect(
    earthlyStar(
      ctx(
        [
          [7439, 0],
          [7440, 9000],
          [7439, 60000],
          [7441, 70000],
        ],
        [7440, 7441],
      ),
    ).findings,
  ).toEqual([
    {
      job: "AST",
      key: "job.AST.earlyStar",
      severity: "medium",
      confidence: "verified",
      fromMs: 9000,
      toMs: 9000,
      evidence: [9000],
      impact: 1,
      params: { count: 1 },
      source: "ast/modules/EarthlyStar.tsx",
    },
  ]);
});
test("Star missed use counts complete active held cycles; opener and downtime do not warn", () => {
  expect(
    earthlyStar(
      ctx([
        [7439, 7500],
        [7439, 67500],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    earthlyStar(jobInputOf({ job: "AST", durationMs: 59999 })).findings,
  ).toEqual([]);
  expect(earthlyStar(ctx([])).findings[0]?.params["missed"]).toBe(2);
  expect(
    earthlyStar(jobInputOf({ job: "AST", downtime: [[0, 120000]] })).goals,
  ).toEqual([]);
});
test("Helios checks available support, including level-100 Helios Conjunction", () => {
  expect(
    helios(
      ctx([
        [16557, 0],
        [3600, 1000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    helios(
      ctx([
        [16559, 0],
        [37030, 1000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(helios(ctx([[3600, 1000]])).findings).toEqual([
    {
      job: "AST",
      key: "job.AST.helios",
      severity: "minor",
      confidence: "estimated",
      fromMs: 1000,
      toMs: 1000,
      evidence: [1000],
      impact: 1,
      params: { count: 1 },
      source: "ast/modules/Helios.tsx",
    },
  ]);
});
test("Helios at cooldown readiness is checked; both supports unavailable is fine", () => {
  expect(
    helios(
      ctx([
        [16557, 0],
        [3600, 59999],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    helios(
      ctx([
        [16557, 0],
        [3600, 60000],
      ]),
    ).findings,
  ).toHaveLength(1);
  expect(
    helios(
      ctx([
        [16557, 0],
        [16559, 0],
        [37030, 30000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    helios(
      jobInputOf({
        job: "AST",
        skills: skills([[3600, 1000]], [3600]),
        dead: [[0, 2000]],
      }),
    ).findings,
  ).toEqual([]);
});
test("Synastry checks Benefic casts while ready, with a 10-cast severity boundary", () => {
  expect(
    synastry(
      ctx([
        [3612, 0],
        [3610, 1000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(synastry(ctx([[3594, 1000]])).findings).toEqual([
    {
      job: "AST",
      key: "job.AST.synastry",
      severity: "minor",
      confidence: "estimated",
      fromMs: 1000,
      toMs: 1000,
      evidence: [1000],
      impact: 1,
      params: { count: 1 },
      source: "ast/modules/Synastry.tsx",
    },
  ]);
  expect(
    synastry(ctx(Array.from({ length: 10 }, (_, i) => [3594, 1000 + i * 2500])))
      .findings[0]?.severity,
  ).toBe("medium");
  expect(
    synastry(
      jobInputOf({
        job: "AST",
        level: 50,
        skills: skills([[3594, 1000]], [3594]),
      }),
    ).findings,
  ).toEqual([]);
});
test("Macrocosmos opportunity goal uses active held time and preserves a healing reservation caveat", () => {
  expect(macrocosmos(ctx([[25874, 0]])).findings).toEqual([]);
  expect(macrocosmos(ctx([])).findings[0]).toMatchObject({
    key: "job.AST.macrocosmos",
    confidence: "estimated",
    severity: "major",
    impact: 1,
  });
  expect(
    macrocosmos(jobInputOf({ job: "AST", dead: [[0, 120000]] })).goals,
  ).toEqual([]);
  expect(
    macrocosmos(jobInputOf({ job: "AST", durationMs: 2499 })).findings,
  ).toEqual([]);
});
test("cards are tracked only from observed Draw, consumed cards and cut tails do not warn", () => {
  expect(
    droppedDefensives(
      ctx([
        [37017, 0],
        [37024, 1000],
        [37025, 2000],
        [37018, 60000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    droppedDefensives(
      ctx([
        [37018, 0],
        [37017, 60000],
      ]),
    ).findings,
  ).toHaveLength(3);
  expect(droppedDefensives(ctx([])).findings).toEqual([]);
  expect(droppedDefensives(ctx([[37017, 119000]])).findings).toEqual([]);
});
test("a lost prepared card has its availability span and the replacing draw as evidence", () => {
  const r = droppedDefensives(
    ctx([
      [37017, 1000],
      [37025, 2000],
      [37018, 61000],
    ]),
  );
  expect(r.findings).toEqual([
    {
      job: "AST",
      key: "job.AST.droppedDefensive",
      severity: "minor",
      confidence: "verified",
      fromMs: 1000,
      toMs: 61000,
      evidence: [1000, 61000],
      impact: 1,
      params: { actionId: 37024 },
      source: "ast/modules/DroppedDefensives.tsx",
    },
  ]);
});
test("Sun Sign status expiry is checked, inclusive consumption and death are exempt", () => {
  const i = jobInputOf({
    job: "AST",
    effects: [effect(3895, [[1000, 31000]])],
  });
  expect(droppedDefensives(i).findings[0]?.params["actionId"]).toBe(37031);
  expect(
    droppedDefensives({
      ...i,
      row: { ...i.row, skills: skills([[37031, 31000]], []) },
    }).findings,
  ).toEqual([]);
  expect(droppedDefensives({ ...i, deaths: [32000] }).findings).toEqual([]);
  expect(
    droppedDefensives({
      ...i,
      downtime: [[1000, 31000]],
      active: [
        [0, 1000],
        [31000, 120000],
      ],
    }).findings,
  ).toEqual([]);
});

test("all AST modules skip synced and fully inactive pulls", () => {
  for (const module of [
    earthlyStar,
    helios,
    synastry,
    macrocosmos,
    droppedDefensives,
  ]) {
    for (const o of [
      { level: 69 },
      { dead: [[0, 120000]] as [number, number][] },
    ]) {
      expect(module(jobInputOf({ job: "AST", ...o }))).toEqual({
        goals: [],
        findings: [],
      });
    }
  }
});
test("Sun Sign expiry at the pull end is incomplete and short availability is not a drop", () => {
  for (const spans of [[[90000, 120000]], [[1000, 30999]]] as [
    number,
    number,
  ][][]) {
    expect(
      droppedDefensives(
        jobInputOf({ job: "AST", effects: [effect(3895, spans)] }),
      ).findings,
    ).toEqual([]);
  }
});
test("a death or downtime during an early Star does not produce an actionable warning", () => {
  expect(
    earthlyStar(
      jobInputOf({
        job: "AST",
        downtime: [[0, 120000]],
        skills: skills([[7440, 1000]], [], [7440]),
      }),
    ).findings,
  ).toEqual([]);
});
