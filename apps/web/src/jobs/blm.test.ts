import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import {
  hotBlizzard3,
  leylines,
  paradox,
  rotation,
  tincture,
  umbralSoul,
} from "./blm";
import { jobInputOf } from "./fixture";

const input = (casts: [number, number][]) =>
  jobInputOf({
    job: "BLM",
    skills: skills(
      casts,
      casts.map((c) => c[0]),
    ),
  });
test("Paradox is overwritten at the next elemental transition even when another cycle error exists", () => {
  const r = paradox(
    input([
      [152, 0],
      [154, 2000],
      [3576, 4000],
      [152, 6000],
    ]),
  );
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.BLM.paradox",
      confidence: "estimated",
      fromMs: 6000,
      toMs: 6000,
      evidence: [6000],
      impact: 1,
      params: { count: 1 },
    }),
  ]);
});
test("consuming ice Paradox before Fire III prevents overwrite", () => {
  expect(
    paradox(
      input([
        [152, 0],
        [154, 2000],
        [3576, 4000],
        [25797, 5000],
        [152, 6000],
      ]),
    ).findings,
  ).toEqual([]);
});
test("Paradox needs three hearts and does not survive death", () => {
  expect(
    paradox(
      input([
        [152, 0],
        [154, 2000],
        [152, 6000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(
    paradox({
      ...input([
        [152, 0],
        [154, 2000],
        [3576, 4000],
        [152, 6000],
      ]),
      deaths: [5000],
    }).findings,
  ).toEqual([]);
});
test("Umbral Soul is reported separately during active time only", () => {
  const i = input([
    [16506, 1000],
    [16506, 5000],
    [16506, 10000],
  ]);
  const r = umbralSoul({
    ...i,
    active: [
      [0, 5000],
      [10000, 120000],
    ],
  });
  expect(r.findings.map((f) => f.fromMs)).toEqual([1000, 10000]);
  expect(umbralSoul({ ...i, active: [] }).findings).toEqual([]);
});
test("Leylines counts GCD starts under Circle of Power and excludes inactive casts", () => {
  const i = jobInputOf({
    job: "BLM",
    effects: [effect(737, [[0, 10000]]), effect(738, [[0, 2500]])],
    skills: skills(
      [
        [3577, 1000],
        [3577, 5000],
      ],
      [3577],
    ),
  });
  expect(leylines(i).goals[0]?.actual).toBe(50);
  expect(leylines(i).findings[0]).toMatchObject({
    key: "job.BLM.leylines",
    fromMs: 5000,
    evidence: [5000],
    impact: 1,
  });
  expect(leylines({ ...i, active: [[0, 2500]] }).findings).toEqual([]);
  expect(leylines(input([])).goals).toEqual([]);
});
test("Tincture records windows without inventing potion advice", () => {
  const i = jobInputOf({
    job: "BLM",
    effects: [effect(49, [[0, 10000]])],
    skills: skills(
      [
        [3577, 0],
        [3577, 10000],
      ],
      [3577],
    ),
  });
  expect(tincture(i).goals[0]).toMatchObject({
    actual: 1,
    target: 1,
    unit: "count",
  });
  expect(tincture(i).findings).toEqual([]);
  expect(tincture(input([])).goals[0]?.actual).toBe(0);
});

test("only an observed 5+7 opener earns the first-overwrite exemption", () => {
  const opener: [number, number][] = [
    [152, 0],
    ...[1, 2, 3, 4, 5].map((n) => [3577, n * 2500] as [number, number]),
    [16505, 15000],
    [158, 16000],
    ...[1, 2, 3, 4, 5, 6, 7].map(
      (n) => [3577, 16000 + n * 2500] as [number, number],
    ),
    [36989, 35000],
    [36989, 37500],
    [16505, 40000],
    [154, 42500],
  ];
  expect(paradox(input(opener)).findings).toEqual([]);
  const shifted = opener.map(([a, t]) => [a, t + 60000] as [number, number]);
  expect(paradox(input(shifted)).findings).toEqual([
    expect.objectContaining({ fromMs: 102500 }),
  ]);
});

test("a Manafont refill before any GCD could spend the marker is not a player loss", () => {
  expect(
    paradox(
      input([
        [152, 0],
        [154, 5000],
        [158, 5500],
      ]),
    ).findings,
  ).toEqual([]);
});

test("Paradox at exactly one active GCD is actionable; downtime cannot supply that GCD", () => {
  const i = input([
    [152, 0],
    [154, 5000],
    [158, 7500],
  ]);
  expect(paradox(i).findings[0]).toMatchObject({
    fromMs: 7500,
    severity: "major",
  });
  expect(
    paradox({
      ...i,
      active: [
        [0, 5000],
        [7000, 120000],
      ],
    }).findings,
  ).toEqual([]);
});

test("Leylines attributes a cast by its GCD start, including the consumed buff's end", () => {
  const ss = skills([[3577, 5000]], [3577]).map((s) => ({
    ...s,
    starts: [2000],
  }));
  const i = jobInputOf({
    job: "BLM",
    skills: ss,
    effects: [effect(737, [[0, 3000]]), effect(738, [[0, 2000]])],
  });
  expect(leylines(i).goals[0]?.actual).toBe(100);
  expect(leylines(i).findings).toEqual([]);
});

test("Despair is independently reported and a death-interrupted cycle is exempt", () => {
  const i = input([
    [152, 0],
    [3577, 2500],
    [3577, 5000],
    [3577, 7500],
    [154, 10000],
  ]);
  expect(rotation(i).findings).toContainEqual(
    expect.objectContaining({
      key: "job.BLM.despair",
      fromMs: 0,
      toMs: 10000,
      impact: 1,
    }),
  );
  expect(rotation({ ...i, deaths: [9000] }).findings).toEqual([]);
  expect(
    rotation(
      input([
        [152, 0],
        [3577, 2500],
        [3577, 5000],
        [3577, 7500],
      ]),
    ).findings,
  ).toEqual([]);
});
test("Hot Blizzard III is an observation without assuming spare instant casts", () => {
  expect(
    hotBlizzard3(
      input([
        [152, 0],
        [154, 10000],
      ]),
    ).goals[0],
  ).toMatchObject({ actual: 1, target: 1 });
  expect(hotBlizzard3(input([[154, 1000]])).goals[0]?.actual).toBe(0);
  expect(
    hotBlizzard3(
      input([
        [152, 0],
        [154, 10000],
      ]),
    ).findings,
  ).toEqual([]);
});

test("Fire IV and Flare Star losses remain visible together; full cycles meet all goals", () => {
  const cycle = (n: number, star: boolean): [number, number][] => [
    [154, 0],
    [3576, 2500],
    [25797, 5000],
    [152, 7500],
    ...Array.from(
      { length: n },
      (_, k) => [3577, 10000 + k * 2500] as [number, number],
    ),
    [16505, 10000 + n * 2500],
    ...(star ? [[36989, 12500 + n * 2500] as [number, number]] : []),
    [154, star ? 15000 + n * 2500 : 12500 + n * 2500],
  ];
  const bad = rotation(input(cycle(5, false)));
  expect(bad.findings).toEqual([
    expect.objectContaining({
      key: "job.BLM.fire4",
      fromMs: 0,
      toMs: 25000,
      impact: 1,
    }),
    expect.objectContaining({
      key: "job.BLM.flareStar",
      fromMs: 0,
      toMs: 25000,
      impact: 1,
    }),
  ]);
  const good = rotation(input(cycle(6, true)));
  expect(good.findings).toEqual([]);
  expect(good.goals.map((g) => [g.actual, g.target])).toEqual([
    [6, 6],
    [1, 1],
    [1, 1],
  ]);
  const i = input(cycle(5, false));
  expect(
    rotation({
      ...i,
      active: [
        [0, 25000],
        [30000, 120000],
      ],
    }).findings,
  ).toEqual([]);
});
