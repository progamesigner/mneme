import { simulateGauges } from "../gauges";
import { gaugeSpecs } from "../job-gauges";
import type { ReportRow } from "../report";
import type {
  Finding,
  Goal,
  JobInput,
  JobResult,
  Severity,
  Span,
} from "./finding";

// Helpers shared by the four tank modules (pld, war, drk, gnb).

// A status removed by the cast that uses it is logged slightly after the cast.
export const USE_SLACK_MS = 600;

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

// Active time (JobInput.active) inside [from, to].
export function activeIn(
  input: Pick<JobInput, "active">,
  from: number,
  to: number,
): number {
  return sum(
    input.active.map(([a, b]) =>
      Math.max(0, Math.min(b, to) - Math.max(a, from)),
    ),
  );
}

// One stay of a self status: from its first 26 line to the 30 line that ends it, to a refresh (a new 26 while
// it was up), or to the window's end.
export type Instance = Readonly<{
  from: number;
  to: number;
  end: "removed" | "overwritten" | "open";
}>;

export function instances(input: JobInput, effectId: number): Instance[] {
  const events = input.row.statusEvents
    .filter((e) => e.self && e.effectId === effectId)
    .sort((a, b) => a.at - b.at);
  const out: Instance[] = [];
  let open: number | undefined;
  for (const e of events) {
    if (e.kind === "add") {
      // A second line in the same millisecond is the same application.
      if (open !== undefined && e.at === open) continue;
      if (open !== undefined)
        out.push({ from: open, to: e.at, end: "overwritten" });
      open = e.at;
    } else if (open !== undefined) {
      out.push({ from: open, to: e.at, end: "removed" });
      open = undefined;
    }
  }
  if (open !== undefined)
    out.push({ from: open, to: input.durationMs, end: "open" });
  return out;
}

export type Cast = Readonly<{ id: number; at: number }>;

// The player's own casts in time order (a pet's apart).
export function ownCasts(row: ReportRow): Cast[] {
  return row.skills
    .filter((s) => !s.pet)
    .flatMap((s) => s.times.map((at) => ({ id: s.actionId, at })))
    .sort((a, b) => a.at - b.at);
}

export function castIn(
  casts: readonly Cast[],
  ids: readonly number[],
  from: number,
  to: number,
): Cast | undefined {
  return casts.find((c) => ids.includes(c.id) && c.at >= from && c.at <= to);
}

export const inSpans = (spans: readonly Span[], t: number) =>
  spans.some(([a, b]) => a <= t && t <= b);

// Resource waste from the gauge replay (job-gauges.ts), as a count goal (target 0) and one finding over the wasted
// moments when the amount reaches the first tier. tiers: [minimum waste, severity], ascending.
export function gaugeWaste(
  input: JobInput,
  o: Readonly<{
    job: string;
    key: string;
    gauge: string;
    tiers: readonly (readonly [number, Severity])[];
    source: string;
  }>,
): JobResult {
  const specs = gaugeSpecs(
    input.row.abbreviation,
    input.window.patch,
    input.row.level,
  );
  if (specs === undefined) return { goals: [], findings: [] };
  const track = simulateGauges(
    specs,
    input.row.skills,
    input.row.effects,
    input.deaths,
    input.durationMs,
  ).find((t) => t.key === o.gauge);
  if (track === undefined) return { goals: [], findings: [] };
  const goal: Goal = {
    job: o.job,
    key: o.key,
    actual: track.wasted,
    target: 0,
    unit: "count",
    higherIsBetter: false,
    confidence: "estimated",
    source: o.source,
  };
  const tier = [...o.tiers].reverse().find(([min]) => track.wasted >= min);
  const first = track.wastes[0];
  const last = track.wastes[track.wastes.length - 1];
  if (tier === undefined || first === undefined || last === undefined)
    return { goals: [goal], findings: [] };
  const finding: Finding = {
    job: o.job,
    key: o.key,
    severity: tier[1],
    confidence: "estimated",
    fromMs: first[0],
    toMs: last[0],
    evidence: track.wastes.map(([at]) => at),
    impact: track.wasted,
    params: { wasted: Math.round(track.wasted), times: track.wastes.length },
    source: o.source,
  };
  return { goals: [goal], findings: [finding] };
}
