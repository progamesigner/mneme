import { type GaugeSpec, simulateGauges } from "../gauges";
import { gaugeSpecs } from "../job-gauges";
import { byLength, lengthOf, outside, overlap, type Span } from "../spans";
import type { JobInput, JobModule, Severity } from "./finding";
import {
  activeAt,
  anyStatus,
  castsOf,
  endedByDeath,
  type Ids,
  instances,
  NONE,
  type Rule,
  round1,
  sum,
  timesOf,
  useOf,
} from "./kit";

// Kinds of rule that several jobs share; a job file gives the numbers.

type Uptime = Readonly<{
  target: number;
  // When the buff was up: the player's spans of these statuses, or the spans a job works out itself.
  up: Ids | ((i: JobInput) => readonly Span[] | undefined);
  // The stretch before the buff first comes up is not counted, up to this many GCDs (the player cannot have it before
  // its first applier); the number with it is then uptimeFull in the finding.
  openerGcds?: number;
  // What uptimeFull is a share of: the time the player could act, or the whole pull.
  fullOver?: "active" | "pull";
  evidence?: (i: JobInput, drop: Span) => readonly number[];
}>;

// A self-buff uptime goal (xivanalysis checklist: status uptime over the pull) measured over active time, with one
// finding at the longest drop of at least one GCD when under target: major when more than 10 points under, else medium.
export const uptime =
  (r: Rule, o: Uptime): JobModule =>
  (i) => {
    const up = typeof o.up === "function" ? o.up(i) : anyStatus(i, o.up);
    if (up === undefined) return NONE;
    const share = (spans: readonly Span[]) => {
      const whole = lengthOf(spans);
      return whole > 0
        ? (sum(spans, ([a, b]) => overlap(up, a, b)) / whole) * 100
        : 0;
    };
    const grace = Math.min(up[0]?.[0] ?? 0, (o.openerGcds ?? 0) * i.gcdMs);
    const counted = i.active
      .map(([a, b]): Span => [Math.max(a, grace), b])
      .filter(([a, b]) => b > a);
    const actual = share(counted);
    const goals = [r.goal(actual, o.target, { unit: "percent" })];
    const drops = counted
      .flatMap(([a, b]) => outside(a, b, up))
      .filter(([a, b]) => b - a >= i.gcdMs)
      .sort(byLength);
    const [worst] = drops;
    if (actual >= o.target || !worst) return { goals, findings: [] };
    const full =
      o.fullOver === "pull" ? [[0, i.durationMs] as const] : i.active;
    const params = {
      uptime: round1(actual),
      target: o.target,
      drops: drops.length,
      ...((o.openerGcds || o.fullOver) && { uptimeFull: round1(share(full)) }),
    };
    return {
      goals,
      findings: [
        r.finding(
          actual < o.target - 10 ? "major" : "medium",
          worst,
          worst[1] - worst[0],
          params,
          { evidence: o.evidence?.(i, worst) ?? [] },
        ),
      ],
    };
  };

export const gaugeTrack = (
  i: JobInput,
  key: string,
  specs: readonly GaugeSpec[] | undefined = gaugeSpecs(
    i.row.abbreviation,
    i.window.patch,
    i.row.level,
  ),
) =>
  specs &&
  simulateGauges(
    specs,
    i.row.skills,
    i.row.effects,
    i.deaths,
    i.durationMs,
  ).find((t) => t.key === key);

// Resource waste from the gauge replay (job-gauges.ts), as a count goal (target 0) and one finding over the wasted
// moments when the amount reaches the first tier. tiers: [minimum waste, severity], ascending.
export const gaugeWaste =
  (
    r: Rule,
    gauge: string,
    tiers: readonly (readonly [number, Severity])[],
  ): JobModule =>
  (i) => {
    const track = gaugeTrack(i, gauge);
    if (!track) return NONE;
    const { wasted, wastes } = track;
    const severity = tiers.findLast(([min]) => wasted >= min)?.[1];
    return {
      goals: [r.limit(wasted)],
      findings: severity
        ? r.moments(
            severity,
            wastes.map(([at]) => at),
            { wasted: Math.round(wasted), times: wastes.length },
            { impact: wasted },
          )
        : [],
    };
  };

// Casts that are a mistake whenever the player could act, one finding each.
export const misuse =
  (r: Rule, ids: Ids, severity: Severity): JobModule =>
  (i) => {
    const bad = timesOf(i, ids).filter((at) => activeAt(i, at));
    return {
      goals: [r.limit(bad.length)],
      findings: bad.map((at) => r.finding(severity, [at, at], 1, { count: 1 })),
    };
  };

export type Chain = Readonly<{
  // The chain in order: the first action starts it and the last ends it.
  own: Ids;
  gcds: Ids;
  // Actions that end it early.
  breakers: Ids;
}>;

// xivanalysis' parallel combo trackers. A chain collects its own actions and is broken by its first action or a breaker.
// It counts unless the player died in it or the pull ended first. A missing GCD step is a lost weaponskill; only
// missing oGCD continuations is the smaller loss.
export const chain =
  (r: Rule, { own, gcds, breakers }: Chain): JobModule =>
  (i) => {
    const ended: { from: number; to: number; hits: number[] }[] = [];
    let open: (typeof ended)[number] | undefined;
    for (const { id, at } of castsOf(i, [...own, ...breakers])) {
      const starts = id === own[0];
      if (open && (starts || breakers.includes(id))) {
        ended.push({ ...open, to: at });
        open = undefined;
      }
      if (starts) open = { from: at, to: at, hits: [] };
      if (!open || !own.includes(id)) continue;
      open.hits.push(id);
      if (id !== own.at(-1)) continue;
      ended.push({ ...open, to: at });
      open = undefined;
    }
    const all = ended.filter(
      (c) => !i.deaths.some((d) => d >= c.from && d <= c.to),
    );
    if (!all.length) return NONE;
    const bad = all.filter((c) => c.hits.length < own.length);
    return {
      goals: [r.percent(all.length - bad.length, all.length)],
      findings: bad.map(({ from, to, hits }) => {
        const missingGcd =
          gcds.length - hits.filter((h) => gcds.includes(h)).length;
        return r.finding(
          missingGcd > 0 ? "major" : "medium",
          [from, to],
          own.length - hits.length,
          { hits: hits.length, expected: own.length, missingGcd },
        );
      }),
    };
  };

// Instances of a self status that ended without the cast that uses them, death and the pull's end left out.
export const unspent = (
  i: JobInput,
  status: number,
  ids: Ids,
  refreshSlackMs?: number,
) =>
  instances(i, status).filter(
    (s) =>
      s.end !== "open" &&
      !useOf(i, s, ids, refreshSlackMs) &&
      !endedByDeath(i, s.to),
  );
