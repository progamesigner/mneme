import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { confiteor, oathGauge, royalAuthority } from "./pld";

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
const GCDS = [16459, 16460, 36918, 36919, 7384, 16458];
const run = (
  m: typeof confiteor,
  o: Omit<Parameters<typeof jobInputOf>[0], "job"> & {
    casts?: [number, number][];
  },
) =>
  m(
    jobInputOf({
      job: "PLD",
      ...o,
      skills: skills(o.casts ?? [], GCDS),
    }),
  );

// Confiteor Ready (3019)
test("a Confiteor Ready spent on Confiteor is no drop", () => {
  const r = run(confiteor, {
    statusEvents: [add(3019, 10000), rem(3019, 12500)],
    casts: [[16459, 12400]],
  });
  expect(r.goals[0]).toMatchObject({ key: "job.PLD.confiteor", actual: 0 });
  expect(r.findings).toEqual([]);
});

test("a Confiteor Ready that times out is one major finding", () => {
  const r = run(confiteor, {
    statusEvents: [add(3019, 10000), rem(3019, 40000)],
  });
  expect(r.goals[0]?.actual).toBe(1);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.PLD.confiteor",
      severity: "major",
      confidence: "verified",
      fromMs: 10000,
      toMs: 40000,
      impact: 4,
      evidence: [10000],
      params: { seconds: 30 },
    }),
  ]);
});

test("Confiteor Ready lost to a death, to the window's end or to downtime is not a drop", () => {
  const dead = run(confiteor, {
    statusEvents: [add(3019, 10000), rem(3019, 12000)],
    dead: [[11000, 20000]],
  });
  const open = run(confiteor, { statusEvents: [add(3019, 100000)] });
  const nothingToDo = run(confiteor, {
    statusEvents: [add(3019, 10000), rem(3019, 40000)],
    downtime: [[9000, 41000]],
  });
  for (const r of [dead, open, nothingToDo]) {
    expect(r.goals[0]?.actual).toBe(0);
    expect(r.findings).toEqual([]);
  }
});

test("a use right at the removal stamp counts (boundary)", () => {
  const r = run(confiteor, {
    statusEvents: [add(3019, 10000), rem(3019, 40000)],
    casts: [[16459, 40500]],
  });
  expect(r.findings).toEqual([]);
});

// Royal Authority chain (1902) and Divine Might (2673)
const chain = (at: number) => [add(1902, at)];
test("a full Atonement chain meets the goal with no finding", () => {
  const r = run(royalAuthority, {
    statusEvents: chain(10000),
    casts: [
      [16460, 12500],
      [36918, 15000],
      [36919, 17500],
    ],
  });
  expect(r.goals).toEqual([
    expect.objectContaining({
      key: "job.PLD.royalAuthority",
      actual: 100,
      target: 94,
    }),
  ]);
  expect(r.findings).toEqual([]);
});

test("a chain that skips Supplication is a medium finding with its numbers", () => {
  const r = run(royalAuthority, {
    statusEvents: [...chain(10000), ...chain(50000)],
    casts: [
      [16460, 12500],
      [36919, 15000],
      [16460, 52500],
      [36918, 55000],
      [36919, 57500],
    ],
  });
  expect(r.goals[0]?.actual).toBeCloseTo((5 / 6) * 100);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.PLD.royalAuthority",
      severity: "medium",
      fromMs: 10000,
      toMs: 50000,
      impact: 1,
      params: { missed: 1, used: 2 },
      evidence: [12500, 15000],
    }),
  ]);
});

test("a dropped Atonement loses the chain: major", () => {
  const r = run(royalAuthority, { statusEvents: chain(10000) });
  expect(r.findings[0]).toMatchObject({
    severity: "major",
    impact: 3,
    params: { missed: 3, used: 0 },
  });
});

test("a chain cut off by the window's end or a death is not counted against the player", () => {
  const end = run(royalAuthority, {
    statusEvents: chain(118000),
    casts: [[16460, 118500]],
  });
  expect(end.goals[0]).toMatchObject({ actual: 100 });
  expect(end.findings).toEqual([]);
  const died = run(royalAuthority, {
    statusEvents: chain(10000),
    casts: [[16460, 12500]],
    deaths: [14000],
    dead: [[14000, 120000]],
  });
  expect(died.goals[0]).toMatchObject({ actual: 100 });
  expect(died.findings).toEqual([]);
});

test("Divine Might used by Holy Spirit or Holy Circle counts; an overwritten stack is missed", () => {
  const r = run(royalAuthority, {
    statusEvents: [
      add(2673, 10000),
      rem(2673, 12600),
      add(2673, 30000),
      add(2673, 33000),
      rem(2673, 36000),
    ],
    casts: [
      [7384, 12500],
      [16458, 35000],
    ],
  });
  const g = r.goals.find((x) => x.key === "job.PLD.divineMight");
  expect(g?.actual).toBeCloseTo((2 / 3) * 100);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.PLD.divineMight",
      severity: "medium",
      fromMs: 30000,
      toMs: 33000,
      params: { overwritten: 1 },
    }),
  ]);
});

test("no Atonement or Divine Might gain gives no royalAuthority goal", () => {
  expect(run(royalAuthority, {}).goals).toEqual([]);
});

test("Oath gauge waste is a minor estimate; the gauge starts full so auto attacks waste", () => {
  const r = oathGauge(
    jobInputOf({
      job: "PLD",
      skills: skills(
        [
          [7, 1000],
          [7, 4000],
        ],
        [],
      ),
    }),
  );
  expect(r.goals[0]).toMatchObject({
    key: "job.PLD.oathGauge",
    confidence: "estimated",
  });
  expect(r.findings[0]).toMatchObject({
    severity: "minor",
    confidence: "estimated",
  });
});
