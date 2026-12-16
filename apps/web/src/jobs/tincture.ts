import type { JobInput, JobResult } from "./finding";

const MEDICATED = 49;

// Tincture (core/modules/Tincture.ts is a table without an evaluator): an observation, never advice. Counts Medicated
// windows overlapping the pull, so a potion drunk just before the pull counts; target = actual, never a miss.
export function tinctureGoal(input: JobInput, job: string): JobResult {
  const actual = input.row.effects
    .filter((e) => e.effectId === MEDICATED)
    .flatMap((e) => e.spans)
    .filter(([a, b]) => a < input.durationMs && b > 0).length;
  return {
    goals: [
      {
        job,
        key: `job.${job}.tincture`,
        actual,
        target: actual,
        unit: "count",
        higherIsBetter: true,
        confidence: "verified",
        source: "core/modules/Tincture.ts",
      },
    ],
    findings: [],
  };
}
