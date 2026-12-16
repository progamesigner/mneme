import { describe, expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { type ProcCheck, procCheck } from "./procs";
import { skills } from "./test-fixtures";

const add = (effectId: number, at: number, count = 0): OwnStatus => ({
  kind: "add",
  effectId,
  self: true,
  targetId: "10000001",
  at,
  durationMs: 30000,
  count,
});
const remove = (effectId: number, at: number): OwnStatus => ({
  ...add(effectId, at),
  kind: "remove",
  durationMs: undefined,
});
type Options = {
  deaths?: number[];
  dead?: [number, number][];
  downtime?: [number, number][];
  durationMs?: number;
};
const run = (
  job: string,
  casts: [number, number][],
  statuses: OwnStatus[],
  o: Options = {},
) =>
  procCheck(
    job,
    skills(casts, []),
    statuses,
    o.deaths ?? [],
    o.dead ?? [],
    o.downtime ?? [],
    o.durationMs ?? 120000,
  ) as ProcCheck;
const issues = (c: ProcCheck) =>
  c.issues.map((i) => `${i.type}:${i.statusId}@${i.at}x${i.lost}`);

// DRG Dive Ready 1243 -> Mirage Dive 7399 (drops reported, overwrites not).
// GNB Ready to Rip 1842 -> Jugular Rip 16156 (both reported).
describe("procs", () => {
  test("a used proc is fine; an unused one that runs out is dropped", () => {
    const used = run(
      "DRG",
      [[7399, 3000]],
      [add(1243, 1000), remove(1243, 3600)],
    );
    expect(used.rows).toEqual([
      { statusId: 1243, gained: 1, used: 1, dropped: 0, overwritten: 0 },
    ]);
    expect(issues(used)).toEqual([]);
    const lost = run("DRG", [], [add(1243, 1000), remove(1243, 16000)]);
    expect(issues(lost)).toEqual(["dropped:1243@16000x1"]);
  });

  test("a proc gained again while active is overwritten, when the job reports it", () => {
    expect(
      issues(
        run("GNB", [], [add(1842, 1000), add(1842, 5000), remove(1842, 9000)]),
      ),
    ).toEqual(["overwritten:1842@5000x1", "dropped:1842@9000x1"]);
    // DRG overwrites are not reported; BLM Thunderhead may be overwritten.
    expect(issues(run("DRG", [], [add(1243, 1000), add(1243, 5000)]))).toEqual(
      [],
    );
    expect(issues(run("BLM", [], [add(3870, 1000), add(3870, 5000)]))).toEqual(
      [],
    );
  });

  test("stacked procs: lower-count lines are spent stacks; leftovers are dropped", () => {
    // WAR Inner Release 1177 (3 stacks) -> Fell Cleave 3549.
    const c = run(
      "WAR",
      [
        [3549, 2000],
        [3549, 4500],
      ],
      [
        add(1177, 1000, 3),
        add(1177, 2600, 2),
        add(1177, 5100, 1),
        remove(1177, 16000),
      ],
    );
    expect(c.rows).toEqual([
      { statusId: 1177, gained: 3, used: 2, dropped: 1, overwritten: 0 },
    ]);
    expect(issues(c)).toEqual(["dropped:1177@16000x1"]);
  });

  test("ends from a death, downtime or the pull end are not dropped", () => {
    const one = (at: number, o: Options) =>
      issues(run("DRG", [], [add(1243, 1000), remove(1243, at)], o));
    // The log removes statuses about 2 s before the death line.
    expect(one(10000, { deaths: [12000] })).toEqual([]);
    expect(one(10000, { deaths: [13000] })).toEqual(["dropped:1243@10000x1"]);
    expect(one(10000, { dead: [[9000, 20000]] })).toEqual([]);
    expect(one(10000, { downtime: [[9000, 11000]] })).toEqual([]);
    expect(one(10000, { durationMs: 10000 })).toEqual([]);
    // Casts during downtime do not use a proc.
    expect(
      issues(
        run("DRG", [[7399, 3000]], [add(1243, 1000), remove(1243, 16000)], {
          downtime: [[2000, 4000]],
        }),
      ),
    ).toEqual(["dropped:1243@16000x1"]);
  });

  test("a cast uses the earliest open proc it can, Hyperphantasia spells more than one", () => {
    // PCT Aetherhues 3675 and Hyperphantasia 3688 (5 stacks) both take Aero in Green 34651.
    const c = run(
      "PCT",
      [[34651, 3000]],
      [add(3688, 1000, 5), add(3675, 2000), remove(3675, 3600)],
    );
    expect(c.rows.map((r) => [r.statusId, r.used])).toEqual([
      [3675, 1],
      [3688, 1],
    ]);
    // DNC Silken Symmetry 2693 and Flourishing Symmetry 3017 share Reverse Cascade 15991: only one is used.
    const d = run(
      "DNC",
      [[15991, 3000]],
      [
        add(3017, 1000),
        add(2693, 2000),
        remove(3017, 3600),
        remove(2693, 20000),
      ],
    );
    expect(issues(d)).toEqual(["dropped:2693@20000x1"]);
  });

  test("RPR: Enhanced Gibbet applied again within 2.3 s is ignored; reaping procs are not reported", () => {
    const c = run(
      "RPR",
      [[24382, 4000]],
      [
        add(2588, 1000),
        add(2588, 2000),
        remove(2588, 4600),
        add(2591, 5000),
        remove(2591, 9000),
      ],
    );
    expect(issues(c)).toEqual([]);
    expect(c.rows).toEqual([
      { statusId: 2588, gained: 1, used: 1, dropped: 0, overwritten: 0 },
    ]);
  });

  test("statuses on others and jobs without procs are left out", () => {
    expect(
      issues(run("DRG", [], [{ ...add(1243, 1000), self: false }])),
    ).toEqual([]);
    expect(procCheck("PLD", [], [], [], [], [], 1000)).toBeUndefined();
  });
});
