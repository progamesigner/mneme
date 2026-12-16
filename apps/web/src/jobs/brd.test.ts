import { expect, test } from "vitest";
import { skills } from "../rotation/test-fixtures";
import { driftingEa } from "./brd";
import { jobInputOf } from "./fixture";

const EA = 3558;
const brd = (at: number[], extra = {}) =>
  jobInputOf({
    job: "BRD",
    skills: skills(
      at.map((t): [number, number] => [EA, t]),
      [],
    ),
    ...extra,
  });

test("Empyreal Arrow on cooldown has no drift finding", () => {
  expect(driftingEa(brd([1000, 16000, 31000, 46000])).findings).toEqual([]);
});

test("a late Empyreal Arrow is a drift finding with the BRD key and source", () => {
  const r = driftingEa(brd([1000, 16000, 38000]));
  expect(r.findings).toEqual([
    expect.objectContaining({
      job: "BRD",
      key: "job.BRD.driftingEa",
      severity: "medium",
      source: "brd/modules/DriftingEa.tsx",
      params: { action: EA, count: 1, totalMs: 7000, worstMs: 7000 },
    }),
  ]);
});

test("a downtime over 15 s allows 4 s more after it ends", () => {
  const dt = { downtime: [[20000, 60000]] as [number, number][] };
  expect(driftingEa(brd([1000, 16000, 63900], dt)).findings).toEqual([]);
  expect(driftingEa(brd([1000, 16000, 66100], dt)).findings).toHaveLength(1);
});
