import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { mnkCheck } from "./mnk";
import { skills } from "./test-fixtures";

const GCDS = [
  53, 74, 54, 61, 56, 66, 36945, 36946, 36947, 36948, 25768, 25769, 25765, 4262,
];
const st = (
  kind: "add" | "remove",
  effectId: number,
  at: number,
  count = 0,
): OwnStatus => ({
  kind,
  effectId,
  self: true,
  targetId: "10000001",
  at,
  durationMs: 30000,
  count,
});
const forms = (...steps: [number, number, number][]) =>
  steps.flatMap(([form, from, to]) => [
    st("add", form, from),
    st("remove", form, to),
  ]);

test("forms: an opo-opo GCD in raptor form resets it; Form Shift outside downtime skips a GCD", () => {
  const m = mnkCheck(
    skills(
      [
        [53, 1000],
        [74, 3000],
        [4262, 5000],
        [4262, 40000],
      ],
      GCDS,
    ),
    forms(
      [108, 1000, 3000],
      [107, 3000, 5000],
      [108, 5000, 38000],
      [108, 38500, 40000],
    ),
    [],
    [[38000, 39000]],
    60000,
  );
  expect([m.reset, m.skipped, m.formless, m.dropped]).toEqual([1, 1, 0, 0]);
});

test("Perfect Balance counts form GCDs and Form Shift until the blitz, or 20 s after it ends", () => {
  const m = mnkCheck(
    skills(
      [
        [69, 1000],
        [74, 2000],
        [4262, 4000],
        [54, 6000],
        [36948, 8000],
        [69, 30000],
        [74, 31000],
      ],
      GCDS,
    ),
    [
      st("add", 110, 1000, 3),
      st("add", 110, 2000, 2),
      st("remove", 110, 6000),
      st("add", 110, 30000, 3),
      st("remove", 110, 50000),
    ],
    [],
    [],
    90000,
  );
  expect(m.balances).toEqual([
    { at: 1000, stacks: 3, used: 2, bads: 1 },
    { at: 30000, stacks: 3, used: 1, bads: 0 },
  ]);
});

test("nadi: a second Elixir Burst overcaps; with both nadi held at the end one Phantom Rush is lost", () => {
  const m = mnkCheck(
    skills(
      [
        [36948, 1000],
        [36948, 20000],
        [25768, 40000],
      ],
      GCDS,
    ),
    [],
    [],
    [],
    60000,
  );
  expect([m.nadiOvercap, m.lostPhantomRushes]).toEqual([1, 1]);
});

test("bookending: Formless Fist on an opo-opo GCD, Perfect Balance after one; each blitz under Formless overwrites", () => {
  const m = mnkCheck(
    skills(
      [
        [36948, 1000],
        [36945, 3000],
        [69, 3500],
        [36948, 10000],
        [25769, 12000],
        [25765, 30000],
      ],
      GCDS,
    ),
    [st("add", 2513, 1000), st("remove", 2513, 3000), st("add", 2513, 10000)],
    [],
    [],
    60000,
  );
  expect([
    m.formlessUse,
    m.balanceAfterOpo,
    m.formlessOverwrites,
    m.revolutions,
  ]).toEqual([{ correct: 1, total: 3 }, { correct: 1, total: 1 }, 2, 1]);
});
