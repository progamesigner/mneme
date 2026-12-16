import { expect, test } from "vitest";
import { effect } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { tinctureGoal } from "./tincture";

test("Tincture counts potion windows overlapping the pull, pre-pull ones included, and never gives a finding", () => {
  const run = (spans: [number, number][]) =>
    tinctureGoal(
      jobInputOf({
        job: "SAM",
        durationMs: 100000,
        effects: [effect(49, spans)],
      }),
      "SAM",
    );
  // A pre-pull potion shows as a span clipped to 0; a second one at 60 s.
  const r = run([
    [0, 28000],
    [60000, 90000],
  ]);
  expect(r.goals).toEqual([
    expect.objectContaining({
      key: "job.SAM.tincture",
      actual: 2,
      target: 2,
      unit: "count",
    }),
  ]);
  expect(r.findings).toEqual([]);
  // None: still a goal of 0 out of 0, so the page can say no potion was seen.
  expect(run([]).goals[0]).toMatchObject({ actual: 0, target: 0 });
});
