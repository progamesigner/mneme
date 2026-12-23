import { expect, test } from "vitest";
import { effect } from "../rotation/test-fixtures";
import { tincture as blm } from "./blm";
import { jobInputOf } from "./fixture";
import { jobResult } from "./index";
import { tincture } from "./pct";
import { tincture as rdm } from "./rdm";
import { tincture as smn } from "./smn";

test("Tincture counts overlapping windows, including a prepull potion", () => {
  const i = jobInputOf({
    job: "PCT",
    effects: [
      effect(49, [
        [-1000, 29000],
        [60000, 90000],
        [120000, 120000],
      ]),
    ],
  });
  expect(tincture(i)).toEqual({
    goals: [
      expect.objectContaining({
        key: "job.PCT.tincture",
        actual: 2,
        target: 2,
        unit: "count",
        confidence: "verified",
      }),
    ],
    findings: [],
  });
  expect(tincture(jobInputOf({ job: "PCT" })).goals[0]?.actual).toBe(0);
});

test.each([
  ["BLM", blm],
  ["SMN", smn],
  ["RDM", rdm],
  ["PCT", tincture],
] as const)(
  "%s observes potion windows without implying missed potions",
  (job, module) => {
    const i = jobInputOf({
      job,
      effects: [
        effect(49, [
          [0, 30000],
          [60000, 90000],
        ]),
      ],
    });
    expect(module(i)).toEqual({
      goals: [
        expect.objectContaining({
          key: `job.${job}.tincture`,
          actual: 2,
          target: 2,
          confidence: "verified",
        }),
      ],
      findings: [],
    });
    const synced = jobInputOf({ job, level: 69 });
    expect(jobResult(synced.window, synced.row)).toBeUndefined();
  },
);

test.each([
  ["BLM", blm],
  ["SMN", smn],
  ["RDM", rdm],
  ["PCT", tincture],
] as const)(
  "%s counts a prepull potion still active at the pull start",
  (job, module) => {
    const i = jobInputOf({ job, effects: [effect(49, [[0, 29000]])] });
    expect(module(i).goals[0]?.actual).toBe(1);
    const atStart = {
      ...i,
      row: {
        ...i.row,
        statusEvents: [
          {
            kind: "add" as const,
            effectId: 49,
            self: true,
            targetId: "10000001",
            at: 0,
            durationMs: 30000,
            count: 0,
          },
        ],
      },
    };
    expect(module(atStart).goals[0]?.actual).toBe(1);
  },
);
