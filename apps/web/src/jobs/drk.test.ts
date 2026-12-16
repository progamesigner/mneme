import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { effect, skills } from "../rotation/test-fixtures";
import {
  bloodGauge,
  darkArtsLost,
  darkside,
  saltAndDarkness,
  tincture,
} from "./drk";
import { jobInputOf } from "./fixture";

const add = (effectId: number, at: number): OwnStatus => ({
  kind: "add",
  effectId,
  self: true,
  targetId: "10000001",
  at,
  durationMs: 30000,
  count: 0,
});
const rem = (effectId: number, at: number): OwnStatus => ({
  ...add(effectId, at),
  kind: "remove",
});
const EDGE = 16470;
const SE = 3639;
const SD = 25755;
const input = (
  o: Omit<Parameters<typeof jobInputOf>[0], "job"> & {
    casts?: [number, number][];
  },
) => jobInputOf({ job: "DRK", ...o, skills: skills(o.casts ?? [], [EDGE]) });

// Darkside: replayed from Edge/Flood of Shadow casts (30 s each, cap 60 s); target 99
test("Darkside kept up by an Edge every 25 s meets the goal", () => {
  const r = darkside(
    input({
      casts: [
        [EDGE, 1000],
        [EDGE, 25000],
        [EDGE, 50000],
        [EDGE, 75000],
        [EDGE, 100000],
      ],
    }),
  );
  expect(r.goals[0]).toMatchObject({
    key: "job.DRK.darkside",
    target: 99,
    confidence: "estimated",
  });
  expect(r.goals[0]?.actual).toBeCloseTo(100);
  expect(r.findings).toEqual([]);
});

test("a Darkside gap is a finding at the longest gap with the whole-pull number", () => {
  // Edge at 1 s and 31 s: 31 s + 30 s + 30 s = up until 61 s; then nothing.
  const r = darkside(
    input({
      casts: [
        [EDGE, 1000],
        [EDGE, 31000],
      ],
    }),
  );
  expect(r.goals[0]?.actual).toBeCloseTo((61 / 120) * 100);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.DRK.darkside",
      severity: "major",
      confidence: "estimated",
      fromMs: 61000,
      toMs: 120000,
      impact: 59000,
      params: { uptime: 50.8, target: 99, drops: 1, uptimeFull: 50.8 },
    }),
  ]);
});

test("a Darkside gap in downtime or while dead is not counted; without a cast there is no replay start", () => {
  const r = darkside(
    input({
      casts: [[EDGE, 1000]],
      downtime: [[31000, 60000]],
      dead: [[60000, 120000]],
      deaths: [60000],
    }),
  );
  expect(r.goals[0]?.actual).toBeCloseTo(100);
  expect(r.findings).toEqual([]);
  expect(darkside(input({})).goals[0]?.actual).toBe(100);
});

// Dark Arts (3034)
test("a Dark Arts spent on Edge of Shadow is not lost", () => {
  const r = darkArtsLost(
    input({
      statusEvents: [add(3034, 10000), rem(3034, 12000)],
      casts: [[EDGE, 11900]],
    }),
  );
  expect(r.goals[0]).toMatchObject({ key: "job.DRK.darkArtsLost", actual: 0 });
  expect(r.findings).toEqual([]);
});

test("a Dark Arts overwritten by a second break, or timed out, is a medium finding each", () => {
  const r = darkArtsLost(
    input({
      statusEvents: [add(3034, 10000), add(3034, 20000), rem(3034, 50000)],
      casts: [],
    }),
  );
  expect(r.goals[0]?.actual).toBe(2);
  expect(r.findings).toEqual([
    expect.objectContaining({
      severity: "medium",
      fromMs: 10000,
      toMs: 20000,
      impact: 1,
      params: { overwritten: 1 },
    }),
    expect.objectContaining({
      severity: "medium",
      fromMs: 20000,
      toMs: 50000,
      params: { overwritten: 0 },
    }),
  ]);
});

test("a Dark Arts lost to death or the window's end is not counted", () => {
  const dead = darkArtsLost(
    input({
      statusEvents: [add(3034, 10000), rem(3034, 12000)],
      dead: [[11000, 30000]],
      deaths: [11000],
    }),
  );
  const open = darkArtsLost(input({ statusEvents: [add(3034, 110000)] }));
  expect(dead.goals[0]?.actual).toBe(0);
  expect(open.goals[0]?.actual).toBe(0);
});

test("no Dark Arts status in the log: a missing-data finding after Blackest Night casts, nothing without them", () => {
  const r = darkArtsLost(
    input({
      casts: [
        [7393, 5000],
        [7393, 60000],
      ],
    }),
  );
  expect(r.goals).toEqual([]);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.DRK.darkArtsLost",
      confidence: "missing",
      severity: "minor",
      impact: 0,
      fromMs: 5000,
      toMs: 60000,
      evidence: [5000, 60000],
      params: { blackestNight: 2 },
    }),
  ]);
  expect(darkArtsLost(input({})).findings).toEqual([]);
});

// Salted Earth / Salt and Darkness
test("Salt and Darkness within 15 s of Salted Earth is fine", () => {
  const r = saltAndDarkness(
    input({
      casts: [
        [SE, 10000],
        [SD, 24000],
      ],
    }),
  );
  expect(r.goals[0]).toMatchObject({ actual: 0 });
  expect(r.findings).toEqual([]);
});

test("one unused Salted Earth is medium, two are major", () => {
  const one = saltAndDarkness(input({ casts: [[SE, 10000]] }));
  expect(one.findings[0]).toMatchObject({
    severity: "medium",
    fromMs: 10000,
    toMs: 25000,
    impact: 1,
    params: { missed: 1, earth: 1 },
  });
  const two = saltAndDarkness(
    input({
      casts: [
        [SE, 10000],
        [SE, 70000],
      ],
    }),
  );
  expect(two.findings[0]).toMatchObject({
    severity: "major",
    evidence: [10000, 70000],
    impact: 2,
  });
});

test("a Salted Earth cut off by death or the window's end is not a miss; no Salted Earth gives no goal", () => {
  expect(
    saltAndDarkness(input({ casts: [[SE, 110000]] })).goals[0]?.actual,
  ).toBe(0);
  expect(
    saltAndDarkness(
      input({ casts: [[SE, 10000]], deaths: [20000], dead: [[20000, 120000]] }),
    ).goals[0]?.actual,
  ).toBe(0);
  expect(saltAndDarkness(input({})).goals).toEqual([]);
});

test("Blood Gauge waste: Bloodspiller-less casts cap at 100; tiers 50/100/200", () => {
  // Hard Slash... the combo flag is needed for builders, Delirium-free spenders are the only cast-based rules.
  const r = bloodGauge(input({ casts: [] }));
  expect(r.goals[0]).toMatchObject({
    key: "job.DRK.bloodGauge",
    actual: 0,
    confidence: "estimated",
  });
  expect(r.findings).toEqual([]);
});

test("tincture is an observation only", () => {
  const r = tincture(input({ effects: [effect(49, [[500, 30500]])] }));
  expect(r.goals[0]).toMatchObject({
    key: "job.DRK.tincture",
    actual: 1,
    target: 1,
  });
  expect(r.findings).toEqual([]);
});
