import { deadSpans, mergeSpans, outside } from "../cooldowns";
import { estimateGcdMs } from "../gcd";
import type { ReportRow, WindowReport } from "../report";

export type Span = readonly [number, number];

// How bad a finding is; the page sorts by severity first, then by impact within it.
export type Severity = "major" | "medium" | "minor";
// verified: the log proves it; estimated: a model or an assumption decides it; missing: data the check needs is absent
// (the page lists what is missing and gives no advice).
export type Confidence = "verified" | "estimated" | "missing";

// One concrete thing a player could do better (or a check that could not be made). Messages are i18n keys:
// `${key}.text` says what happened and `${key}.next` what to do next time, both with params.
export type Finding = Readonly<{
  job: string;
  key: string;
  severity: Severity;
  confidence: Confidence;
  // The moment or stretch to review, ms from the window start.
  fromMs: number;
  toMs: number;
  // Offsets of the casts or events the finding is based on (shown as evidence and on the timeline).
  evidence: readonly number[];
  // Loss in GCDs (missed or wasted) or ms; used to sort within a severity. 0 when unknown.
  impact: number;
  params: Readonly<Record<string, string | number>>;
  // The xivanalysis module this follows, or "" for an own rule.
  source: string;
}>;

// A target on the job's checklist: actual and target in the same unit (percent unless unit says otherwise).
export type Goal = Readonly<{
  job: string;
  key: string;
  actual: number;
  target: number;
  unit: "percent" | "count";
  // Higher is better unless false (for example overcapped resources).
  higherIsBetter: boolean;
  confidence: Confidence;
  source: string;
}>;

export type JobResult = Readonly<{
  goals: readonly Goal[];
  findings: readonly Finding[];
}>;

// What a job module sees for one player in one window. Times are ms from the window start.
export type JobInput = Readonly<{
  row: ReportRow;
  window: WindowReport;
  durationMs: number;
  // The player's deaths (offsets), dead spans, the window's downtime and both merged.
  deaths: readonly number[];
  dead: readonly Span[];
  downtime: readonly Span[];
  // Where the player could act: [0, duration] minus dead spans and downtime; and its length.
  active: readonly Span[];
  activeMs: number;
  // The player's GCD estimate, else 2500.
  gcdMs: number;
}>;

// A job module: one xivanalysis module or own rule set. Pure: same input, same result.
export type JobModule = (input: JobInput) => JobResult;

// A job's modules and the goal/finding keys matched against an independent check on real logs; the page labels
// the others as checked on synthetic cases only.
export type JobRules = Readonly<{
  modules: readonly JobModule[];
  verified: readonly string[];
  // The modules that also hold for a synced player, with the level from which nothing they expect is missing.
  synced?: readonly (readonly [module: JobModule, level: number])[];
}>;

const total = (spans: readonly Span[]) =>
  spans.reduce((sum, [a, b]) => sum + b - a, 0);

// The shared denominator: [0, duration] minus the player's dead spans and the window's downtime.
export function activeSpans(
  durationMs: number,
  dead: readonly Span[],
  downtime: readonly Span[],
): readonly Span[] {
  return outside(0, durationMs, mergeSpans(dead, downtime));
}

export function jobInput(
  window: WindowReport,
  row: ReportRow,
): JobInput | undefined {
  const durationMs = window.durationMs;
  if (durationMs === undefined || durationMs <= 0) return undefined;
  const deaths = window.deaths
    .filter((d) => d.player === row.player)
    .map((d) => d.offsetMs);
  const dead = deadSpans(window, row.player);
  const active = activeSpans(durationMs, dead, window.downtime);
  return {
    row,
    window,
    durationMs,
    deaths,
    dead,
    downtime: window.downtime,
    active,
    activeMs: total(active),
    gcdMs: estimateGcdMs(row.skills, deaths) ?? 2500,
  };
}

// Time inside the active spans covered by the player's own spans of any of the statuses, as a percent of active time.
export function activeUptime(
  input: Pick<JobInput, "row" | "active" | "activeMs">,
  statuses: readonly number[],
): number {
  if (input.activeMs <= 0) return 0;
  const spans = mergeSpans(
    [],
    input.row.effects
      .filter((e) => statuses.includes(e.effectId))
      .flatMap((e) => e.spans),
  );
  let covered = 0;
  for (const [a, b] of input.active)
    covered += b - a - total(outside(a, b, spans));
  return (covered / input.activeMs) * 100;
}

const RANK: Readonly<Record<Severity, number>> = {
  major: 0,
  medium: 1,
  minor: 2,
};

// Severity first, then larger impact, then earlier.
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      RANK[a.severity] - RANK[b.severity] ||
      b.impact - a.impact ||
      a.fromMs - b.fromMs,
  );
}

export function runJob(
  modules: readonly JobModule[],
  input: JobInput,
): JobResult {
  const results = modules.map((m) => m(input));
  return {
    goals: results.flatMap((r) => r.goals),
    findings: sortFindings(results.flatMap((r) => r.findings)),
  };
}
