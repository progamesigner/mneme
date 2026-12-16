import { ownCasts } from "../rotation/windows";
import type { Finding, JobModule, JobRules } from "./finding";

// Nominal 7.3 costs from xivanalysis ACTIONS/WHM; savings are a model, not measured MP changes.
const COSTS: Readonly<Record<number, number>> = {
  119: 400,
  120: 400,
  121: 400,
  124: 900,
  125: 2400,
  127: 400,
  128: 600,
  131: 1500,
  132: 400,
  133: 1000,
  135: 1000,
  137: 400,
  139: 400,
  3568: 400,
  3572: 400,
  7431: 400,
  16532: 400,
  16533: 400,
  25859: 400,
  25860: 400,
  37010: 1000,
};
const FREE = [16531, 16534, 16535, 37009];
const SOURCE = "whm/modules/Thinair.tsx";

// Thin Air discounts the next paid spell; the source's red/green MP display becomes a review point.
export const thinAir: JobModule = (input) => {
  if ((input.row.level ?? 0) < 100 || input.activeMs <= 0)
    return { goals: [], findings: [] };
  const casts = ownCasts(input.row.skills).filter((c) => c.gcd);
  const findings: Finding[] = [];
  let checked = 0;
  let good = 0;
  for (const [fromMs, toMs] of input.row.effects
    .filter((e) => e.effectId === 1217)
    .flatMap((e) => e.spans)) {
    if (fromMs < 0 || toMs > input.durationMs) continue;
    const inside = casts.filter(
      (c) => fromMs <= c.at && c.at <= toMs && !FREE.includes(c.actionId),
    );
    const cast = inside[0];
    // Freecure also removes Cure II's cost, so this cast cannot establish a Thin Air saving.
    if (
      cast?.actionId === 135 &&
      input.row.effects.some(
        (e) =>
          e.effectId === 155 &&
          e.spans.some(([a, b]) => a <= cast.at && cast.at <= b),
      )
    )
      continue;
    if (!cast && (toMs >= input.durationMs || toMs - fromMs < 12000)) continue;
    const at = cast?.at ?? toMs;
    if (!input.active.some(([a, b]) => a <= at && at < b)) continue;
    if (
      !cast &&
      (!input.active.some(([a, b]) => a <= fromMs && toMs < b) ||
        input.deaths.some((d) => fromMs <= d && d <= toMs + 2500))
    )
      continue;
    const savedMp = cast ? COSTS[cast.actionId] : 0;
    if (savedMp === undefined) {
      findings.push({
        job: "WHM",
        key: "job.WHM.thinAirMissing",
        severity: "minor",
        confidence: "missing",
        fromMs,
        toMs,
        evidence: [at],
        impact: 0,
        params: { actionId: cast?.actionId ?? 0, missing: "mpCost" },
        source: SOURCE,
      });
      continue;
    }
    checked++;
    if (savedMp >= 900) {
      good++;
      continue;
    }
    findings.push({
      job: "WHM",
      key: "job.WHM.thinAir",
      severity: "minor",
      confidence: "estimated",
      fromMs,
      toMs,
      evidence: cast ? [at] : [],
      impact: 1,
      params: { savedMp, target: 900, actionId: cast?.actionId ?? 0 },
      source: SOURCE,
    });
  }
  return {
    goals: checked
      ? [
          {
            job: "WHM",
            key: "job.WHM.thinAir",
            actual: (good / checked) * 100,
            target: 100,
            unit: "percent",
            higherIsBetter: true,
            confidence: "estimated",
            source: SOURCE,
          },
        ]
      : [],
    findings,
  };
};

export const WHM: JobRules = {
  modules: [thinAir],
  verified: ["job.WHM.thinAir"],
};
