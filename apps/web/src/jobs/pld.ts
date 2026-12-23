import type { Finding, Goal, JobModule, JobRules, Severity } from "./finding";
import {
  activeIn,
  type Cast,
  castIn,
  gaugeWaste,
  instances,
  ownCasts,
  USE_SLACK_MS,
} from "./tank-common";
import { tinctureGoal } from "./tincture";

// PLD: Confiteor (pld/modules/Confiteor.tsx), Royal Authority (RoyalAuthority.tsx), Oath gauge (Gauge.tsx), Tincture.
// Fight or Flight and Requiescat windows live in rotation/jobs.ts.
const CONFITEOR_READY = 3019;
const CONFITEOR = 16459;
const ATONEMENT_READY = 1902;
const DIVINE_MIGHT = 2673;
const ATONEMENT_CHAIN = [16460, 36918, 36919];
const HOLY = [7384, 16458];
const CHAIN_STEP_MS = 30000;

// A Confiteor Ready that ended without Confiteor. Not counted: one that ended by death or with the window, or that
// the player had less than one GCD of active time to use.
export const confiteor: JobModule = (input) => {
  const casts = ownCasts(input.row);
  const dropped = instances(input, CONFITEOR_READY).filter(
    (i) =>
      i.end !== "open" &&
      castIn(casts, [CONFITEOR], i.from, i.to + USE_SLACK_MS) === undefined &&
      !input.dead.some(([a, b]) => a <= i.to && i.to <= b + USE_SLACK_MS) &&
      activeIn(input, i.from, i.to) >= input.gcdMs,
  );
  const source = "pld/modules/Confiteor.tsx";
  const goal: Goal = {
    job: "PLD",
    key: "job.PLD.confiteor",
    actual: dropped.length,
    target: 0,
    unit: "count",
    higherIsBetter: false,
    confidence: "verified",
    source,
  };
  // The Confiteor combo is four casts; dropping Confiteor loses all of them.
  const findings: Finding[] = dropped.map((i) => ({
    job: "PLD",
    key: "job.PLD.confiteor",
    severity: "major",
    confidence: "verified",
    fromMs: i.from,
    toMs: i.to,
    evidence: [i.from],
    impact: 4,
    params: { seconds: Math.round((i.to - i.from) / 100) / 10 },
    source,
  }));
  return { goals: [goal], findings };
};

const percent = (used: number, total: number) =>
  total === 0 ? 0 : (used / total) * 100;

// Atonement, Supplication and Sepulchre per Atonement Ready (xivanalysis counts all three for each one, so a dropped
// Atonement loses the chain), and Divine Might stacks against Holy Spirit and Holy Circle. Target 94% each.
// Deviation: a step is only an opportunity if it was used or the player had a GCD of active time left to use it
// before the next chain, a death or the window's end (xivanalysis counts the cut-off round as missed).
export const royalAuthority: JobModule = (input) => {
  const casts = ownCasts(input.row);
  const chains = instances(input, ATONEMENT_READY);
  let used = 0;
  let total = 0;
  const findings: Finding[] = [];
  const source = "pld/modules/RoyalAuthority.tsx";
  chains.forEach((chain, n) => {
    const next = chains[n + 1]?.from ?? input.durationMs;
    const death = input.deaths.find((d) => d >= chain.from);
    const end = Math.min(next, death ?? Number.POSITIVE_INFINITY);
    const done: boolean[] = [];
    ATONEMENT_CHAIN.forEach((id, k) => {
      const hit = castIn(casts, [id], chain.from, end + USE_SLACK_MS);
      const room = activeIn(
        input,
        chain.from + k * input.gcdMs,
        Math.min(end, chain.from + CHAIN_STEP_MS * (k + 1)),
      );
      if (hit !== undefined) {
        used++;
        total++;
        done.push(true);
      } else if (room >= input.gcdMs) {
        total++;
        done.push(false);
      }
    });
    const missed = done.filter((d) => !d).length;
    if (missed > 0)
      findings.push({
        job: "PLD",
        key: "job.PLD.royalAuthority",
        severity: missed > 1 ? "major" : "medium",
        confidence: "verified",
        fromMs: chain.from,
        toMs: end,
        evidence: casts
          .filter((c) => ATONEMENT_CHAIN.includes(c.id))
          .filter((c) => c.at >= chain.from && c.at <= end + USE_SLACK_MS)
          .map((c) => c.at),
        impact: missed,
        params: { missed, used: done.length - missed },
        source,
      });
  });
  const goals: Goal[] = [];
  const might = divineMight(input, casts);
  if (total > 0)
    goals.push({
      job: "PLD",
      key: "job.PLD.royalAuthority",
      actual: percent(used, total),
      target: 94,
      unit: "percent",
      higherIsBetter: true,
      confidence: "verified",
      source,
    });
  if (might.total > 0)
    goals.push({
      job: "PLD",
      key: "job.PLD.divineMight",
      actual: percent(might.used, might.total),
      target: 94,
      unit: "percent",
      higherIsBetter: true,
      confidence: "verified",
      source,
    });
  const keep = (key: string, actual: number) =>
    actual < 94 ? findings.filter((f) => f.key === key) : [];
  return {
    goals,
    findings: [
      ...keep("job.PLD.royalAuthority", percent(used, total)),
      ...(might.total > 0 && percent(might.used, might.total) < 94
        ? might.findings
        : []),
    ],
  };
};

function divineMight(
  input: Parameters<JobModule>[0],
  casts: readonly Cast[],
): { used: number; total: number; findings: Finding[] } {
  let used = 0;
  let total = 0;
  const findings: Finding[] = [];
  for (const i of instances(input, DIVINE_MIGHT)) {
    const slack = i.end === "overwritten" ? 0 : USE_SLACK_MS;
    const hit = castIn(casts, HOLY, i.from, i.to + slack);
    const death = input.dead.some(
      ([a, b]) => a <= i.to && i.to <= b + USE_SLACK_MS,
    );
    if (hit !== undefined) {
      used++;
      total++;
    } else if (!death && activeIn(input, i.from, i.to) >= input.gcdMs) {
      total++;
      findings.push({
        job: "PLD",
        key: "job.PLD.divineMight",
        severity: "medium" as Severity,
        confidence: "verified",
        fromMs: i.from,
        toMs: i.to,
        evidence: [i.from],
        impact: 1,
        params: { overwritten: i.end === "overwritten" ? 1 : 0 },
        source: "pld/modules/RoyalAuthority.tsx",
      });
    }
  }
  return { used, total, findings };
}

// Oath Gauge lost to the cap (pld/modules/Gauge.tsx: minor); the replay is an estimate.
export const oathGauge: JobModule = (input) =>
  gaugeWaste(input, {
    job: "PLD",
    key: "job.PLD.oathGauge",
    gauge: "oath",
    tiers: [[1, "minor"]],
    source: "pld/modules/Gauge.tsx",
  });

export const tincture: JobModule = (input) => tinctureGoal(input, "PLD");

export const PLD: JobRules = {
  modules: [confiteor, royalAuthority, oathGauge, tincture],
  verified: [
    "job.PLD.confiteor",
    "job.PLD.royalAuthority",
    "job.PLD.divineMight",
    "job.PLD.oathGauge",
    "job.PLD.tincture",
  ],
  synced: [
    [confiteor, 90],
    [royalAuthority, 70],
    [oathGauge, 70],
    [tincture, 70],
  ],
};
