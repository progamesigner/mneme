import { mergeSpans } from "../cooldowns";
import type { Finding, JobInput, JobResult, Severity, Span } from "./finding";

// The player's own (non-pet) cast times of any of the actions, in order.
export function castTimes(
  input: Pick<JobInput, "row">,
  ids: readonly number[],
): number[] {
  return input.row.skills
    .filter((s) => !s.pet && ids.includes(s.actionId))
    .flatMap((s) => s.times)
    .sort((a, b) => a - b);
}

// Pet casts (the Automaton Queen's) of any of the actions, in order.
export function petCastTimes(
  input: Pick<JobInput, "row">,
  ids: readonly number[],
): number[] {
  return input.row.skills
    .filter((s) => s.pet && ids.includes(s.actionId))
    .flatMap((s) => s.times)
    .sort((a, b) => a - b);
}

export const overlapMs = (from: number, to: number, spans: readonly Span[]) =>
  spans.reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(to, b) - Math.max(from, a)),
    0,
  );

// Severity from a count: minor at 1, medium at `medium`, major at `major`.
export function tier(count: number, medium: number, major: number): Severity {
  return count >= major ? "major" : count >= medium ? "medium" : "minor";
}

export type DriftRule = Readonly<{
  job: string;
  key: string;
  ids: readonly number[];
  cooldownMs: number;
  // Drift up to this is forgiven; after a downtime longer than minDowntimeMs the cooldown is also allowed reopenerMs.
  bufferMs: number;
  reopenerMs: number;
  minDowntimeMs: number;
  source: string;
}>;

// xivanalysis brd DriftingEa and mch Drift: a use is drifted when it comes later than the previous use plus the
// cooldown. A cooldown that ends in unavailable time waits for its end. Deviation: time dead counts as unavailable
// like downtime (xivanalysis reads downtime only). One finding per action with the count and the worst gap;
// impact is the total drift in ms.
export function driftOf(input: JobInput, rule: DriftRule): JobResult {
  const off = mergeSpans(input.dead, input.downtime);
  const findings: Finding[] = [];
  for (const id of rule.ids) {
    const times = castTimes(input, [id]);
    let start = 0;
    const drifts: { from: number; at: number; ms: number }[] = [];
    for (const at of times) {
      let expected = Math.min(start + rule.cooldownMs, at);
      const gap = off.find(([a, b]) => expected >= a && expected < b);
      if (gap) {
        expected = gap[1];
        if (gap[1] - gap[0] > rule.minDowntimeMs) expected += rule.reopenerMs;
      }
      const ms = Math.max(0, at - expected);
      if (ms > rule.bufferMs) drifts.push({ from: start, at, ms });
      start = at;
    }
    const worst = drifts.reduce<(typeof drifts)[number] | undefined>(
      (w, d) => (w === undefined || d.ms > w.ms ? d : w),
      undefined,
    );
    if (worst === undefined) continue;
    const total = drifts.reduce((s, d) => s + d.ms, 0);
    findings.push({
      job: rule.job,
      key: rule.key,
      severity:
        total >= rule.cooldownMs
          ? "major"
          : worst.ms >= 5000
            ? "medium"
            : "minor",
      confidence: "verified",
      fromMs: worst.from,
      toMs: worst.at,
      evidence: drifts.map((d) => d.at),
      impact: total,
      params: {
        action: id,
        count: drifts.length,
        totalMs: total,
        worstMs: worst.ms,
      },
      source: rule.source,
    });
  }
  return { goals: [], findings };
}
