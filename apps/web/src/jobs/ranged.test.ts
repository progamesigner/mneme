import { expect, test } from "vitest";
import { skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { castTimes, driftOf } from "./ranged";

const EA = 3558;
const rule = {
  job: "BRD",
  key: "job.BRD.driftingEa",
  ids: [EA],
  cooldownMs: 15000,
  bufferMs: 2000,
  reopenerMs: 4000,
  minDowntimeMs: 15000,
  source: "brd/modules/DriftingEa.tsx",
};
const withCasts = (at: number[], extra = {}) =>
  jobInputOf({
    job: "BRD",
    skills: skills(
      at.map((t): [number, number] => [EA, t]),
      [],
    ),
    ...extra,
  });

test("castTimes lists the player's own casts of the actions in order", () => {
  expect(castTimes(withCasts([30000, 10000]), [EA])).toEqual([10000, 30000]);
});

test("casts on cooldown give no finding", () => {
  expect(driftOf(withCasts([0, 15000, 30100, 45200]), rule).findings).toEqual(
    [],
  );
});

test("a late cast gives one finding with the worst gap and the total", () => {
  const r = driftOf(withCasts([5000, 20000, 41000, 56000]), rule);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.BRD.driftingEa",
      fromMs: 20000,
      toMs: 41000,
      evidence: [41000],
      impact: 6000,
      params: { action: EA, count: 1, totalMs: 6000, worstMs: 6000 },
    }),
  ]);
});

test("drift inside the buffer is forgiven (boundary)", () => {
  expect(driftOf(withCasts([0, 15000, 32000]), rule).findings).toEqual([]);
  expect(driftOf(withCasts([0, 15000, 32001]), rule).findings).toHaveLength(1);
});

test("a cooldown that ends in downtime is measured from the downtime's end", () => {
  const ok = driftOf(
    withCasts([0, 15000, 45500], { downtime: [[20000, 40000]] }),
    rule,
  );
  expect(ok.findings).toEqual([]);
  const late = driftOf(
    withCasts([0, 15000, 48000], { downtime: [[20000, 40000]] }),
    rule,
  );
  expect(late.findings[0]?.params).toMatchObject({ worstMs: 4000 });
});

test("a short downtime has no reopener allowance", () => {
  const r = driftOf(
    withCasts([0, 15000, 40000], { downtime: [[20000, 30000]] }),
    rule,
  );
  expect(r.findings[0]?.params).toMatchObject({ worstMs: 10000 });
});

test("time dead counts like downtime", () => {
  const r = driftOf(
    withCasts([0, 15000, 62000], { dead: [[20000, 60000]], deaths: [20000] }),
    rule,
  );
  expect(r.findings).toEqual([]);
});

test("severity: a whole lost use is major, a gap of 5 s or more medium, else minor", () => {
  const sev = (at: number[]) =>
    driftOf(withCasts(at), rule).findings[0]?.severity;
  expect(sev([0, 15000, 34000])).toBe("minor");
  expect(sev([0, 15000, 36000])).toBe("medium");
  expect(sev([0, 15000, 36000, 66000])).toBe("major");
});

test("no casts, no finding", () => {
  expect(driftOf(withCasts([]), rule).findings).toEqual([]);
});
