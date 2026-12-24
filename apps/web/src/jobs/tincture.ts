import type { JobInput, JobModule, JobResult } from "./finding";
import { rule, statusSpans } from "./kit";

const MEDICATED = 49;

// Tincture (core/modules/Tincture.ts is a table without an evaluator): an observation, never advice. Counts Medicated
// windows overlapping the pull, so a potion drunk just before the pull counts; target = actual, never a miss.
export function tinctureGoal(i: JobInput, job: string): JobResult {
  const n = statusSpans(i, MEDICATED).filter(
    ([a, b]) => a < i.durationMs && b > 0,
  ).length;
  const { goal } = rule(job, `job.${job}.tincture`, "core/modules/Tincture.ts");
  return { goals: [goal(n, n)], findings: [] };
}
export const tinctureOf =
  (job: string): JobModule =>
  (i) =>
    tinctureGoal(i, job);
