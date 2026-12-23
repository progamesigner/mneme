import { outside } from "../cooldowns";
import { MIN_LEVEL } from "../level";
import { ownCasts } from "../rotation/windows";
import type { Finding, Goal, JobInput, JobModule, JobRules } from "./finding";

const enabled = (input: JobInput) => (input.row.level ?? 0) >= MIN_LEVEL;
const activeAt = (input: JobInput, at: number) =>
  input.active.some(([a, b]) => a <= at && at <= b);

export const rprDesign: JobModule = (input) => {
  const goals: Goal[] = [],
    findings: Finding[] = [];
  if (!enabled(input)) return { goals, findings };
  const source = "rpr/modules/DeathsDesign.tsx",
    key = "job.RPR.deathsDesign";
  const events = input.row.statusEvents.filter(
    (e) => e.effectId === 2586 && !e.self,
  );
  const casts = input.row.skills
    .filter((s) => !s.pet && ![24378, 24379].includes(s.actionId))
    .flatMap((s) =>
      s.times.flatMap((at, i) =>
        s.hit[i] && activeAt(input, at)
          ? [{ at, enemies: s.enemies[i] ?? [] }]
          : [],
      ),
    )
    .filter((c) => c.enemies.length > 0)
    .sort((a, b) => a.at - b.at);
  if (!casts.length) return { goals, findings };
  if (!events.length)
    return {
      goals,
      findings: [
        {
          job: "RPR",
          key: "job.RPR.deathsDesignMissing",
          severity: "minor",
          confidence: "missing",
          fromMs: 0,
          toMs: input.durationMs,
          evidence: [],
          impact: 0,
          params: { missing: "Death's Design 26/30" },
          source,
        },
      ],
    };
  const missed: number[] = [];
  for (const c of casts) {
    const covered = c.enemies.every((id) => {
      let end = -Infinity;
      for (const e of events) {
        if (e.at > c.at) continue;
        if (e.targetId === id)
          end =
            e.kind === "remove" ? -Infinity : e.at + (e.durationMs ?? 30000);
      }
      return c.at <= end;
    });
    if (!covered) missed.push(c.at);
  }
  // Check enemy-hit casts, rather than union uptime across foes with different lifetimes.
  goals.push({
    job: "RPR",
    key,
    actual: (100 * (casts.length - missed.length)) / casts.length,
    target: 100,
    unit: "percent",
    higherIsBetter: true,
    confidence: "verified",
    source,
  });
  if (missed.length)
    findings.push({
      job: "RPR",
      key,
      severity: missed.length >= 5 ? "major" : "medium",
      confidence: "verified",
      fromMs: missed[0] ?? 0,
      toMs: missed.at(-1) ?? 0,
      evidence: missed,
      impact: missed.length,
      params: { unbuffed: missed.length, total: casts.length },
      source,
    });
  return { goals, findings };
};

function stacks(
  input: JobInput,
  builders: readonly number[],
  consumers: readonly number[],
  gain: number,
  rule: string,
) {
  const goals: Goal[] = [],
    findings: Finding[] = [];
  if (!enabled(input)) return { goals, findings };
  const source = `rpr/modules/${rule}.tsx`,
    key = `job.RPR.${rule.toLowerCase()}`;
  const droppers = [
    24373, 24374, 24375, 24378, 24379, 24380, 24381, 24387, 24388, 24386, 24377,
    24376, 24385,
  ];
  let count = 0,
    from = 0,
    generated = 0,
    used = 0,
    deathIndex = 0;
  for (const c of ownCasts(input.row.skills)) {
    while ((input.deaths[deathIndex] ?? Infinity) <= c.at) {
      count = 0;
      deathIndex++;
    }
    if (consumers.includes(c.actionId)) {
      if (count > 0) {
        count--;
        used++;
      }
      continue;
    }
    if (!builders.includes(c.actionId) && !droppers.includes(c.actionId))
      continue;
    if (count > 0 && input.active.some(([a, b]) => a <= from && c.at <= b))
      findings.push({
        job: "RPR",
        key,
        severity: count >= 2 ? "major" : "medium",
        confidence: "estimated",
        fromMs: from,
        toMs: c.at,
        evidence: [from, c.at],
        impact: count,
        params: { lost: count },
        source,
      });
    count = builders.includes(c.actionId) ? gain : 0;
    if (count) {
      from = c.at;
      generated += gain;
    }
  }
  // Unspent stacks at death, downtime or pull end have no proven avoidable loss.
  if (generated)
    goals.push({
      job: "RPR",
      key,
      actual: used,
      target: used + findings.reduce((n, f) => n + f.impact, 0),
      unit: "count",
      higherIsBetter: true,
      confidence: "estimated",
      source,
    });
  return { goals, findings };
}
export const rprExecutioner: JobModule = (input) =>
  stacks(input, [24393], [36970, 36971, 36972], 2, "Executioner");
export const rprReaver: JobModule = (input) =>
  stacks(
    input,
    [24389, 24390, 24391, 24392],
    [24382, 24383, 24384],
    1,
    "Reaver",
  );

export const rprHarvestMoon: JobModule = (input) => {
  const goals: Goal[] = [],
    findings: Finding[] = [];
  if (!enabled(input) || input.activeMs < input.gcdMs)
    return { goals, findings };
  const key = "job.RPR.harvestMoon",
    source = "rpr/modules/HarvestMoon.tsx";
  const opportunities = [0];
  for (const [a, b] of input.downtime) {
    if (
      outside(a, b, input.dead).some(([x, y]) => y - x >= 6000) &&
      input.active.some(([x, y]) => x >= b && y - x >= input.gcdMs)
    )
      opportunities.push(b);
  }
  const casts = ownCasts(input.row.skills).filter((c) => c.actionId === 24388);
  const actual = Math.min(casts.length, opportunities.length),
    expected = opportunities.length;
  goals.push({
    job: "RPR",
    key,
    actual,
    target: expected,
    unit: "count",
    higherIsBetter: true,
    confidence: "estimated",
    source,
  });
  if (actual < expected)
    findings.push({
      job: "RPR",
      key,
      severity: "medium",
      confidence: "estimated",
      fromMs: opportunities[actual] ?? 0,
      toMs: input.durationMs,
      evidence: casts.map((c) => c.at),
      impact: expected - actual,
      params: { actual, expected },
      source,
    });
  return { goals, findings };
};

export const rprDrift: JobModule = (input) => {
  const goals: Goal[] = [],
    findings: Finding[] = [];
  if (!enabled(input)) return { goals, findings };
  const casts = ownCasts(input.row.skills).filter((c) => c.actionId === 24393);
  let pairs = 0;
  for (let i = 1; i < casts.length; i++) {
    const prev = casts[i - 1],
      c = casts[i];
    if (!prev || !c || input.deaths.some((d) => prev.at < d && d <= c.at))
      continue;
    const ready = prev.at + 60000;
    const delay = input.active.reduce(
      (n, [a, b]) => n + Math.max(0, Math.min(b, c.at) - Math.max(a, ready)),
      0,
    );
    const phase = ready % 120000;
    // Gluttony can follow the two-minute burst; skip the opener and allow up to 20 s there.
    const allowanceMs =
      ready >= 120000 && (phase <= 20000 || phase >= 117000) ? 20000 : 3000;
    pairs++;
    if (delay > allowanceMs)
      findings.push({
        job: "RPR",
        key: "job.RPR.gluttonyDrift",
        severity: "minor",
        confidence: "estimated",
        fromMs: ready,
        toMs: c.at,
        evidence: [prev.at, c.at],
        impact: delay,
        params: { delayMs: delay, allowanceMs },
        source: "rpr/modules/Drift.tsx",
      });
  }
  if (pairs)
    goals.push({
      job: "RPR",
      key: "job.RPR.gluttonyDrift",
      actual: pairs - findings.length,
      target: pairs,
      unit: "count",
      higherIsBetter: true,
      confidence: "estimated",
      source: "rpr/modules/Drift.tsx",
    });
  return { goals, findings };
};

export const RPR: JobRules = {
  modules: [rprDesign, rprDrift, rprExecutioner, rprHarvestMoon, rprReaver],
  verified: [
    "job.RPR.deathsDesign",
    "job.RPR.gluttonyDrift",
    "job.RPR.executioner",
    "job.RPR.harvestMoon",
    "job.RPR.reaver",
  ],
  synced: [
    [rprDesign, 70],
    [rprDrift, 76],
    [rprHarvestMoon, 82],
    [rprReaver, 70],
    [rprExecutioner, 96],
  ],
};
