import { simulateGauges } from "../gauges";
import { JOB_GAUGES } from "../job-gauges";
import { MIN_LEVEL } from "../level";
import { ownCasts } from "../rotation/windows";
import type { Finding, Goal, JobModule, JobRules, Span } from "./finding";
import { tinctureGoal } from "./tincture";

const SOURCE = "sch/modules/Aetherflow.tsx";

export const aetherflow: JobModule = (input) => {
  if ((input.row.level ?? 0) < MIN_LEVEL || input.activeMs <= 0)
    return { goals: [], findings: [] };
  const base = JOB_GAUGES["SCH"]?.gauges.find((s) => s.key === "aetherflow");
  if (!base) return { goals: [], findings: [] };
  // The common gauge omits Recitation; its free Indomitability/Excogitation must not spend a stack.
  const spec = {
    ...base,
    rules: base.rules.flatMap((r) =>
      r.delta < 0
        ? [
            { ...r, ids: r.ids.filter((id) => ![3583, 7434].includes(id)) },
            { ...r, ids: [3583, 7434], freeWith: [1896] },
          ]
        : [r],
    ),
  };
  const track = simulateGauges(
    [spec],
    input.row.skills,
    input.row.effects,
    input.deaths,
    input.durationMs,
  )[0];
  const wastes =
    track?.wastes.filter(([at]) =>
      input.active.some(([a, b]) => a <= at && at < b),
    ) ?? [];
  const lost = wastes.reduce((sum, [, n]) => sum + n, 0);
  return {
    goals: [
      {
        job: "SCH",
        key: "job.SCH.aetherflow",
        actual: lost,
        target: 0,
        unit: "count",
        higherIsBetter: false,
        confidence: "estimated",
        source: SOURCE,
      },
    ],
    findings: wastes.map(([at, stacks]) => ({
      job: "SCH",
      key: "job.SCH.aetherflow",
      severity: stacks >= 3 ? "major" : "medium",
      confidence: "estimated",
      fromMs: at,
      toMs: at,
      evidence: [at],
      impact: stacks,
      params: { stacks },
      source: SOURCE,
    })),
  };
};

export const aetherflowDrift: JobModule = (input) => {
  if ((input.row.level ?? 0) < MIN_LEVEL || input.activeMs <= 0)
    return { goals: [], findings: [] };
  const goals: Goal[] = [];
  const findings: Finding[] = [];
  for (const [actionId, recast] of [
    [166, 60000],
    [3587, 180000],
  ] as const) {
    const uses = ownCasts(input.row.skills).filter(
      (c) => c.actionId === actionId,
    );
    if (!uses.length) continue;
    const held: Span[] = [];
    for (let i = 0; i < uses.length; i++) {
      const ready = (uses[i]?.at ?? 0) + recast;
      const end = uses[i + 1]?.at ?? input.durationMs;
      for (const [a, b] of input.active) {
        // A cooldown finishing while unable to act allows three GCDs after returning (xivanalysis).
        const start = Math.max(ready, a + (a > ready ? 7500 : 0));
        if (Math.min(b, end) > start) held.push([start, Math.min(b, end)]);
      }
    }
    const heldMs = held.reduce((s, [a, b]) => s + b - a, 0);
    const missed = Math.floor(heldMs / recast);
    const key =
      actionId === 166 ? "job.SCH.aetherflowDrift" : "job.SCH.dissipationDrift";
    goals.push({
      job: "SCH",
      key,
      actual: uses.length,
      target: uses.length + missed,
      unit: "count",
      higherIsBetter: true,
      confidence: "estimated",
      source: SOURCE,
    });
    const worst = [...held].sort(
      (a, b) => b[1] - b[0] - (a[1] - a[0]) || a[0] - b[0],
    )[0];
    if (missed && worst)
      findings.push({
        job: "SCH",
        key,
        severity: missed >= 2 ? "major" : "medium",
        confidence: "estimated",
        fromMs: worst[0],
        toMs: worst[1],
        evidence: uses.map((c) => c.at),
        impact: heldMs,
        params: { actionId, heldMs, missed },
        source: SOURCE,
      });
  }
  return { goals, findings };
};

export const tincture: JobModule = (input) => tinctureGoal(input, "SCH");

export const SCH: JobRules = {
  modules: [aetherflow, aetherflowDrift, tincture],
  verified: [
    "job.SCH.aetherflow",
    "job.SCH.aetherflowDrift",
    "job.SCH.dissipationDrift",
    "job.SCH.tincture",
  ],
  synced: [
    [aetherflow, 70],
    [aetherflowDrift, 70],
    [tincture, 70],
  ],
};
