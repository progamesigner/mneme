import { expect, test } from "vitest";
import { skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { aetherflow, physick, slipstream, summons } from "./smn";

const input = (casts: [number, number][], durationMs = 120000) =>
  jobInputOf({
    job: "SMN",
    durationMs,
    skills: skills(
      casts,
      casts.map((c) => c[0]),
    ),
  });
test("Aetherflow warns on overwritten stacks, not an unfinished last minute", () => {
  expect(
    aetherflow(
      input([
        [16508, 0],
        [36990, 1000],
        [16508, 60000],
      ]),
    ).findings[0],
  ).toMatchObject({
    key: "job.SMN.aetherflow",
    fromMs: 0,
    toMs: 60000,
    impact: 1,
  });
  expect(
    aetherflow(
      input([
        [16508, 0],
        [36990, 1000],
        [36990, 2000],
        [16508, 60000],
      ]),
    ).findings,
  ).toEqual([]);
  expect(aetherflow(input([[16508, 0]])).findings).toEqual([]);
});
test("Aetherflow prefers Ruin IV over filler and permits two filler casts", () => {
  const r = aetherflow(
    input([
      [16508, 0],
      [3579, 1000],
      [3579, 4000],
      [3579, 7000],
      [16508, 60000],
    ]),
  );
  expect(r.findings.map((f) => f.key)).toContain("job.SMN.ruin4");
  expect(r.findings.map((f) => f.key)).toContain("job.SMN.filler");
  expect(
    aetherflow(
      input([
        [16508, 0],
        [7426, 1000],
        [3579, 4000],
        [3579, 7000],
        [36990, 8000],
        [36990, 9000],
        [16508, 60000],
      ]),
    ).findings,
  ).toEqual([]);
});
test("Physick only warns in active time", () => {
  expect(physick(input([[16230, 1000]])).findings[0]?.impact).toBe(1);
  expect(physick({ ...input([[16230, 1000]]), active: [] }).findings).toEqual(
    [],
  );
});
test("Demi window counts six GCDs, its Astral Flow and Enkindle", () => {
  const good = input([
    [7427, 0],
    ...[1000, 3500, 6000, 8500, 11000, 13500].map(
      (t) => [25820, t] as [number, number],
    ),
    [3582, 2000],
    [7429, 3000],
  ]);
  expect(summons(good).findings).toEqual([]);
  expect(summons(input([[7427, 0]])).findings.map((f) => f.key)).toEqual([
    "job.SMN.demiGcds",
    "job.SMN.demiFlow",
    "job.SMN.enkindle",
  ]);
  expect(summons(input([[7427, 0]], 10000)).findings).toEqual([]);
  expect(
    summons({ ...input([[7427, 0]]), active: [[20000, 120000]] }).findings,
  ).toEqual([]);
});
test("Slipstream tick attribution is missing in aggregate ACT periodic lines", () => {
  expect(slipstream(input([[25837, 1000]])).findings[0]).toMatchObject({
    confidence: "missing",
    impact: 0,
    params: { missing: "逐來源的 Slipstream tick" },
  });
  expect(slipstream(input([])).findings).toEqual([]);
});

test("refill opportunities interrupted by death or downtime cannot prove lost resources", () => {
  const i = input([
    [16508, 0],
    [3579, 1000],
    [3579, 4000],
    [3579, 7000],
    [16508, 60000],
  ]);
  expect(aetherflow({ ...i, deaths: [30000] }).findings).toEqual([]);
  expect(
    aetherflow({
      ...i,
      active: [
        [0, 30000],
        [40000, 120000],
      ],
    }).findings,
  ).toEqual([]);
  expect(
    aetherflow(
      input([
        [16508, 0],
        [36990, 1000],
        [36990, 2000],
        [7426, 3000],
        [3579, 4000],
        [3579, 7000],
        [16508, 60000],
      ]),
    ).findings,
  ).toEqual([]);
});
test.each([
  [1, "minor"],
  [2, "medium"],
  [4, "major"],
] as const)("missing %s demi GCDs has severity %s", (n, severity) => {
  const i = input([
    [7427, 0],
    ...Array.from(
      { length: 6 - n },
      (_, k) => [25820, 1000 + k * 2500] as [number, number],
    ),
    [3582, 2000],
    [7429, 3000],
  ]);
  expect(summons(i).findings).toEqual([
    expect.objectContaining({
      key: "job.SMN.demiGcds",
      severity,
      fromMs: 0,
      toMs: 15000,
      impact: n,
      params: { count: n },
    }),
  ]);
});
test.each([
  [25831, 16514, 25830, 16516],
  [36992, 36994, 36996, 36998],
])("Demi %s checks its own Flow and Enkindle", (id, gcd, flow, enkindle) => {
  const i = input([
    [id, 0],
    ...[1000, 3500, 6000, 8500, 11000, 13500].map(
      (t) => [gcd, t] as [number, number],
    ),
    [flow, 2000],
    [enkindle, 3000],
  ]);
  expect(summons(i).findings).toEqual([]);
  expect(
    summons({
      ...i,
      active: [
        [0, 14999],
        [20000, 120000],
      ],
    }).findings,
  ).toEqual([]);
});
test("Ruin IV in a demi is a separate loss, except exactly at its end", () => {
  expect(
    summons(
      input([
        [7427, 0],
        [7426, 14999],
      ]),
    ).findings,
  ).toContainEqual(
    expect.objectContaining({
      key: "job.SMN.ruin4Demi",
      fromMs: 14999,
      impact: 1,
    }),
  );
  expect(
    summons(
      input([
        [7427, 0],
        [7426, 15000],
      ]),
    ).findings.some((f) => f.key.endsWith("ruin4Demi")),
  ).toBe(false);
});
test("Mountain Buster follows each Topaz spell when an active GCD remains", () => {
  const i = input([
    [7427, 0],
    [25824, 20000],
    [25824, 23000],
    [25836, 24000],
  ]);
  expect(summons(i).findings).toContainEqual(
    expect.objectContaining({
      key: "job.SMN.mountainBuster",
      fromMs: 20000,
      toMs: 23000,
      impact: 1,
    }),
  );
  expect(
    summons(
      input([
        [7427, 0],
        [25824, 20000],
        [25836, 21000],
      ]),
    ).findings.some((f) => f.key.endsWith("mountainBuster")),
  ).toBe(false);
  expect(
    summons(
      input(
        [
          [7427, 0],
          [25824, 20000],
        ],
        22499,
      ),
    ).findings.some((f) => f.key.endsWith("mountainBuster")),
  ).toBe(false);
});
test("Physick at downtime end counts, at active end does not", () => {
  const i = input([
    [16230, 5000],
    [16230, 10000],
  ]);
  expect(
    physick({
      ...i,
      active: [
        [0, 5000],
        [10000, 120000],
      ],
    }).findings.map((f) => f.fromMs),
  ).toEqual([10000]);
  expect(physick(input([])).findings).toEqual([]);
});
