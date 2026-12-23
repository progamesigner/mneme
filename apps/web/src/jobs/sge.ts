import { mergeSpans, outside } from "../cooldowns";
import { MIN_LEVEL } from "../level";
import type { JobModule, JobRules, Span } from "./finding";
import { buffUptime } from "./uptime";

// ACT has self Kardia (2604) and partner Kardion (2605), opposite to xivanalysis's comment.
export const kardia: JobModule = (input) => {
  if ((input.row.level ?? 0) < MIN_LEVEL || input.activeMs <= 0)
    return { goals: [], findings: [] };
  const gaps: Span[] = [];
  let target: string | undefined;
  let absent: number | undefined;
  // Prepull target ids are unavailable; only observed partner removals establish targetless gaps.
  for (const e of input.row.statusEvents) {
    if (e.effectId !== 2605) continue;
    if (e.kind === "add") {
      if (absent !== undefined) gaps.push([absent, e.at]);
      absent = undefined;
      target = e.targetId;
    } else if (target === undefined || target === e.targetId) {
      absent ??= e.at;
      target = undefined;
    }
  }
  if (absent !== undefined) gaps.push([absent, input.durationMs]);
  const result = buffUptime(
    {
      ...input,
      row: {
        ...input.row,
        effects: input.row.effects.map((e) =>
          e.effectId === 2604
            ? {
                ...e,
                spans: e.spans.flatMap(([a, b]) =>
                  outside(a, b, mergeSpans([], gaps)),
                ),
              }
            : e,
        ),
      },
    },
    {
      job: "SGE",
      key: "job.SGE.kardia",
      statuses: [2604],
      target: 100,
      source: "sge/modules/Kardia.tsx",
    },
  );
  return {
    ...result,
    findings: result.findings.map((f) => ({
      ...f,
      evidence: input.row.statusEvents
        .filter(
          (e) => e.effectId === 2605 && f.fromMs <= e.at && e.at <= f.toMs,
        )
        .map((e) => e.at),
    })),
  };
};

export const SGE: JobRules = {
  modules: [kardia],
  verified: ["job.SGE.kardia"],
  synced: [[kardia, 70]],
};
