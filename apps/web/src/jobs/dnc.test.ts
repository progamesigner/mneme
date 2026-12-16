import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import {
  closedPosition,
  devilment,
  lateStandard,
  pooledFeathers,
  standardFinish,
  tincture,
} from "./dnc";
import { jobInputOf } from "./fixture";

const TECH = 16004;
const DEV = 16011;
const FD = 16007;
const FD2 = 16008;
const STD_STEP = 15997;
const GCDS = [16004, 15997, 36985, 15989];
const dnc = (casts: [number, number][], extra = {}) =>
  jobInputOf({
    job: "DNC",
    skills: skills(casts, GCDS),
    durationMs: 400000,
    ...extra,
  });
const fds = (...at: number[]): [number, number][] => at.map((t) => [FD, t]);

test("Devilment right after Technical Finish is on time", () => {
  const r = devilment(
    dnc([
      [TECH, 10000],
      [DEV, 10700],
      [36985, 11000],
    ]),
  );
  expect(r.goals[0]).toMatchObject({
    key: "job.DNC.devilment",
    actual: 100,
    target: 100,
  });
  expect(r.findings).toEqual([]);
});

test("Devilment after another action in the window is late", () => {
  const r = devilment(
    dnc([
      [TECH, 10000],
      [36985, 10700],
      [DEV, 13000],
    ]),
  );
  expect(r.goals[0]?.actual).toBe(0);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.DNC.devilmentLate",
      severity: "minor",
      fromMs: 10000,
      toMs: 30000,
      evidence: [13000],
      impact: 1,
      params: { late: 1, windows: 1 },
    }),
  ]);
});

test("Devilment outside any Technical window is a finding; under another dancer's buff it is not", () => {
  const out = devilment(
    dnc([
      [TECH, 10000],
      [DEV, 10700],
      [DEV, 70000],
    ]),
  );
  expect(out.findings).toEqual([
    expect.objectContaining({
      key: "job.DNC.devilmentOutside",
      severity: "minor",
      evidence: [70000],
      impact: 1,
      params: { outside: 1 },
    }),
  ]);
  const other = devilment(
    dnc([[DEV, 70000]], { effects: [effect(1822, [[69000, 89000]])] }),
  );
  expect(other.findings).toEqual([]);
});

test("a window without Devilment is not evaluated; a Devilment at the window's end (20 s) is outside", () => {
  expect(devilment(dnc([[TECH, 10000]])).goals).toEqual([]);
  const r = devilment(
    dnc([
      [TECH, 10000],
      [DEV, 30000],
    ]),
  );
  expect(r.findings.map((f) => f.key)).toEqual(["job.DNC.devilmentOutside"]);
});

const tech = (at: number, fd: number): [number, number][] => [
  [TECH, at],
  [DEV, at + 700],
  ...fds(...Array.from({ length: fd }, (_, i) => at + 1000 + i * 1500)),
];

test("three feathers in the window pass; the opener window is not evaluated", () => {
  const r = pooledFeathers(dnc([...tech(10000, 0), ...tech(130000, 3)]));
  expect(r.goals).toEqual([
    expect.objectContaining({
      key: "job.DNC.pooledFeathers",
      actual: 100,
      target: 100,
    }),
  ]);
  expect(r.findings).toEqual([]);
});

test("a window with fewer than three feathers after feathers were spent before it is unpooled", () => {
  const r = pooledFeathers(
    dnc([
      ...tech(10000, 3),
      ...fds(100000),
      ...tech(130000, 1),
      ...tech(250000, 1),
    ]),
  );
  expect(r.goals[0]?.actual).toBe(50);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.DNC.pooledFeathers",
      severity: "minor",
      fromMs: 130000,
      toMs: 150000,
      evidence: [130000],
      impact: 1,
      params: { unpooled: 1, evaluated: 2 },
    }),
  ]);
});

test("few feathers are fine when none were spent since the last window (boundary 500 ms)", () => {
  expect(
    pooledFeathers(dnc([...tech(10000, 3), ...tech(130000, 1)])).findings,
  ).toEqual([]);
  // a feather 400 ms after the previous window's end is inside the grace period
  expect(
    pooledFeathers(dnc([...tech(10000, 3), ...fds(30400), ...tech(130000, 1)]))
      .findings,
  ).toEqual([]);
  expect(
    pooledFeathers(dnc([...tech(10000, 3), ...fds(30500), ...tech(130000, 1)]))
      .findings,
  ).toHaveLength(1);
});

test("a window cut by the pull's end only needs the feathers that could fit; a death is not judged", () => {
  const cut = dnc([...tech(10000, 3), ...fds(100000), ...tech(130000, 1)], {
    durationMs: 133000,
  });
  expect(pooledFeathers(cut).findings).toEqual([]);
  const died = dnc([...tech(10000, 3), ...fds(100000), ...tech(130000, 1)], {
    dead: [[105000, 129000]],
    deaths: [105000],
  });
  expect(pooledFeathers(died).goals).toEqual([]);
});

test("Feather Dance II counts as a feather spent", () => {
  const r = pooledFeathers(
    dnc([...tech(10000, 3), [FD2, 100000], ...tech(130000, 1)]),
  );
  expect(r.findings).toHaveLength(1);
});

test("a Standard Step as the last action of a Technical window is late", () => {
  const r = lateStandard(
    dnc([
      [TECH, 10000],
      [36985, 11000],
      [STD_STEP, 29000],
    ]),
  );
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.DNC.lateStandard",
      severity: "minor",
      fromMs: 10000,
      toMs: 30000,
      evidence: [29000],
      impact: 1,
      params: { late: 1, windows: 1 },
    }),
  ]);
  expect(
    lateStandard(
      dnc([
        [TECH, 10000],
        [STD_STEP, 12000],
        [36985, 14000],
      ]),
    ).findings,
  ).toEqual([]);
});

test("Standard Finish and Closed Position uptime follow the 95% goals over active time", () => {
  const up = (id: number, spans: [number, number][], extra = {}) =>
    jobInputOf({ job: "DNC", effects: [effect(id, spans)], ...extra });
  expect(standardFinish(up(1821, [[0, 120000]])).findings).toEqual([]);
  const low = standardFinish(up(1821, [[0, 60000]]));
  expect(low.goals[0]).toMatchObject({
    key: "job.DNC.standardFinish",
    target: 95,
    actual: 50,
  });
  expect(low.findings[0]).toMatchObject({
    key: "job.DNC.standardFinish",
    severity: "major",
  });
  expect(
    closedPosition(up(1823, [[0, 100000]], { downtime: [[100000, 120000]] }))
      .findings,
  ).toEqual([]);
  expect(closedPosition(up(1823, [[0, 50000]])).goals[0]?.key).toBe(
    "job.DNC.closedPosition",
  );
});

test("the Tincture goal counts Medicated windows, with no finding", () => {
  const r = tincture(
    dnc([], {
      effects: [
        effect(49, [
          [0, 30000],
          [150000, 180000],
          [300000, 330000],
        ]),
      ],
    }),
  );
  expect(r.goals).toEqual([
    expect.objectContaining({
      key: "job.DNC.tincture",
      actual: 3,
      target: 3,
      unit: "count",
    }),
  ]);
  expect(r.findings).toEqual([]);
});
