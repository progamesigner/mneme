import { type Cast, ownCasts, ownSpansOf, petCasts, spansOf } from "../own";
import {
  during,
  holds,
  mergeSpans,
  overlap,
  type Span,
  within,
} from "../spans";
import type {
  Confidence,
  Finding,
  Goal,
  JobInput,
  JobModule,
  JobResult,
  JobRules,
  Severity,
} from "./finding";

// What the job rules are written with: questions about one player's window, the goals and findings they lead to, and
// the tables that list a job's rules.

export type Ids = readonly number[];
export const NONE: JobResult = { goals: [], findings: [] };

// A status removed by the cast that uses it is logged slightly after the cast.
export const USE_SLACK_MS = 600;

export const castsOf = (i: Pick<JobInput, "row">, ids?: Ids) => {
  const all = ownCasts(i.row.skills);
  return ids ? all.filter((c) => ids.includes(c.id)) : all;
};
export const timesOf = (i: Pick<JobInput, "row">, ids: Ids) =>
  castsOf(i, ids).map((c) => c.at);
export const petTimesOf = (i: Pick<JobInput, "row">, ids: Ids) =>
  petCasts(i.row.skills)
    .filter((c) => ids.includes(c.id))
    .map((c) => c.at);
export const castIn = (i: JobInput, ids: Ids, from: number, to: number) =>
  castsOf(i).find((c) => ids.includes(c.id) && c.at >= from && c.at <= to);

export const statusSpans = (i: Pick<JobInput, "row">, status: number) =>
  spansOf(i.row.effects, status);
// Only as far as the player gave it themselves (a party buff can come from another player of the job).
export const ownStatusSpans = (i: Pick<JobInput, "row">, status: number) =>
  ownSpansOf(i.row.effects, status);
export const anyStatus = (i: Pick<JobInput, "row">, statuses: Ids) =>
  mergeSpans(...statuses.map((id) => statusSpans(i, id)));
export const has = (i: Pick<JobInput, "row">, status: number, t: number) =>
  within(statusSpans(i, status), t);

export const activeAt = (i: Pick<JobInput, "active">, t: number) =>
  during(i.active, t);
export const activeIn = (i: JobInput, from: number, to: number) =>
  overlap(i.active, from, to);
export const activeAll = (i: JobInput, from: number, to: number) =>
  holds(i.active, from, to);
export const diedIn = (i: JobInput, from: number, to: number) =>
  i.deaths.some((d) => from <= d && d <= to);
export const deadIn = (i: JobInput, from: number, to: number) =>
  overlap(i.dead, from, to) > 0;
export const touches = (spans: readonly Span[], from: number, to: number) =>
  spans.some(([a, b]) => a <= to && b >= from);

// One stay of a self status: from its first 26 line to the 30 line that ends it, to a refresh (a new 26 while
// it was up), or to the window's end.
export type Instance = Readonly<{
  from: number;
  to: number;
  end: "removed" | "overwritten" | "open";
}>;

export function instances(i: JobInput, status: number): Instance[] {
  const out: Instance[] = [];
  let from: number | undefined;
  const close = (to: number, end: Instance["end"]) => {
    if (from !== undefined) out.push({ from, to, end });
    from = undefined;
  };
  for (const e of i.row.statusEvents
    .filter((e) => e.self && e.effectId === status)
    .sort((a, b) => a.at - b.at)) {
    if (e.kind === "remove") close(e.at, "removed");
    // A second line in the same millisecond is the same application.
    else if (e.at !== from) {
      close(e.at, "overwritten");
      from = e.at;
    }
  }
  close(i.durationMs, "open");
  return out;
}
export const endedByDeath = (i: JobInput, at: number) =>
  i.dead.some(([a, b]) => a <= at && at <= b + USE_SLACK_MS);
// The cast that used an instance; a refresh is logged with its own cast, so it leaves no slack.
export const useOf = (
  i: JobInput,
  { from, to, end }: Instance,
  ids: Ids,
  refreshSlackMs = 0,
) =>
  castIn(
    i,
    ids,
    from,
    to + (end === "overwritten" ? refreshSlackMs : USE_SLACK_MS),
  );

export const round1 = (x: number) => Math.round(x * 10) / 10;
export const sum = <T>(list: readonly T[], of: (x: T) => number) =>
  list.reduce((n, x) => n + of(x), 0);

// Severity from an amount: major from the second number, medium from the first, else minor.
export const tier = (n: number, medium: number, major: number): Severity =>
  n >= major ? "major" : n >= medium ? "medium" : "minor";

type Over = Partial<
  Pick<Finding, "confidence" | "evidence" | "fromMs" | "toMs">
>;

// A rule's key and source, and the goals and findings under them.
export function rule(
  job: string,
  key: string,
  source: string,
  confidence: Confidence = "verified",
) {
  const goal = (
    actual: number,
    target: number,
    over: Partial<Goal> = {},
  ): Goal => ({
    job,
    key,
    actual,
    target,
    unit: "count",
    higherIsBetter: true,
    confidence,
    source,
    ...over,
  });
  const finding = (
    severity: Severity,
    [fromMs, toMs]: Span,
    impact: number,
    params: Finding["params"],
    over: Over = {},
  ): Finding => ({
    job,
    key,
    severity,
    confidence,
    fromMs,
    toMs,
    evidence: [fromMs],
    impact,
    params,
    source,
    ...over,
  });
  return {
    goal,
    finding,
    // A count that should stay at or under the target.
    limit: (actual: number, target = 0, over: Partial<Goal> = {}) =>
      goal(actual, target, { higherIsBetter: false, ...over }),
    percent: (part: number, whole: number, target = 100) =>
      goal((part / whole) * 100, target, { unit: "percent" }),
    // One finding for several moments, from the first to the last; none without any.
    moments: (
      severity: Severity,
      times: readonly number[],
      params: Finding["params"],
      over: Over & { impact?: number } = {},
    ): Finding[] => {
      const { impact = times.length, ...rest } = over;
      const [first] = times;
      return first === undefined
        ? []
        : [
            finding(severity, [first, times.at(-1) ?? first], impact, params, {
              evidence: times,
              ...rest,
            }),
          ];
    },
  };
}
export type Rule = ReturnType<typeof rule>;

// A job's rule by its short name and the xivanalysis module it follows.
export const rulesOf =
  (job: string) =>
  (name: string, module: string, confidence?: Confidence): Rule =>
    rule(
      job,
      `job.${job}.${name}`,
      `${job.toLowerCase()}/modules/${module}`,
      confidence,
    );

// A module that says nothing below a level or, with active, for a player who never could act.
export const fromLevel =
  (level: number, module: JobModule, active = false): JobModule =>
  (i) =>
    (i.row.level ?? 0) < level || (active && i.activeMs <= 0)
      ? NONE
      : module(i);

export const together =
  (...modules: readonly JobModule[]): JobModule =>
  (i) => {
    const all = modules.map((m) => m(i));
    return {
      goals: all.flatMap((r) => r.goals),
      findings: all.flatMap((r) => r.findings),
    };
  };

// A job's modules, each with the level from which it holds for a synced player (none: level 100 only), and the names of
// the goals and findings matched against an independent check on real logs.
export const jobRules = (
  job: string,
  modules: readonly (readonly [module: JobModule, syncedFrom?: number])[],
  verified = "",
): JobRules => ({
  modules: modules.map(([m]) => m),
  verified: verified ? verified.split(" ").map((k) => `job.${job}.${k}`) : [],
  synced: modules.flatMap(([m, from]) => (from ? [[m, from] as const] : [])),
});

export type { Cast, Span };
