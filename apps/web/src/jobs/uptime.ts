import { mergeSpans, outside } from "../cooldowns";
import {
  activeUptime,
  type Finding,
  type JobInput,
  type JobResult,
  type Span,
} from "./finding";

// Active stretches of at least one GCD without any of the statuses, longest first.
export function uncovered(
  input: Pick<JobInput, "row" | "active" | "gcdMs">,
  statuses: readonly number[],
): Span[] {
  const spans = mergeSpans(
    [],
    input.row.effects
      .filter((e) => statuses.includes(e.effectId))
      .flatMap((e) => e.spans),
  );
  return input.active
    .flatMap(([a, b]) => outside(a, b, spans))
    .filter(([a, b]) => b - a >= input.gcdMs)
    .sort((x, y) => y[1] - y[0] - (x[1] - x[0]) || x[0] - y[0]);
}

// A self-buff uptime goal (xivanalysis checklist: status uptime over the pull) measured over active time, with one
// finding at the longest drop when under target: major when more than 10 points under, else medium.
export function buffUptime(
  input: JobInput,
  o: Readonly<{
    job: string;
    key: string;
    statuses: readonly number[];
    target: number;
    source: string;
  }>,
): JobResult {
  const actual = activeUptime(input, o.statuses);
  const goal = {
    job: o.job,
    key: o.key,
    actual,
    target: o.target,
    unit: "percent" as const,
    higherIsBetter: true,
    confidence: "verified" as const,
    source: o.source,
  };
  const drops = uncovered(input, o.statuses);
  const worst = drops[0];
  const findings: Finding[] =
    actual >= o.target || worst === undefined
      ? []
      : [
          {
            job: o.job,
            key: o.key,
            severity: actual < o.target - 10 ? "major" : "medium",
            confidence: "verified",
            fromMs: worst[0],
            toMs: worst[1],
            evidence: [],
            impact: worst[1] - worst[0],
            params: {
              uptime: Math.round(actual * 10) / 10,
              target: o.target,
              drops: drops.length,
            },
            source: o.source,
          },
        ];
  return { goals: [goal], findings };
}

// A self-buff uptime over active time that forgives the opener: the stretch before the buff first comes up is not
// counted, up to graceMs (the player cannot have it before its first applier). The full-pull number, as
// xivanalysis measures it, stays in the finding's uptimeFull.
export function uptimeAfterOpener(
  input: JobInput,
  graceMs: number,
  o: Readonly<{
    job: string;
    key: string;
    statuses: readonly number[];
    target: number;
    source: string;
  }>,
): JobResult {
  const first = Math.min(
    ...input.row.effects
      .filter((e) => o.statuses.includes(e.effectId))
      .flatMap((e) => e.spans.map(([a]) => a)),
  );
  const limit = Number.isFinite(first) ? Math.min(first, graceMs) : 0;
  const active = input.active
    .map(([a, b]) => [Math.max(a, limit), b] as const)
    .filter(([a, b]) => b > a);
  const trimmed: JobInput = {
    ...input,
    active,
    activeMs: active.reduce((s, [a, b]) => s + b - a, 0),
  };
  const r = buffUptime(trimmed, o);
  const full = Math.round(activeUptime(input, o.statuses) * 10) / 10;
  return {
    goals: r.goals,
    findings: r.findings.map((f) => ({
      ...f,
      params: { ...f.params, uptimeFull: full },
    })),
  };
}
