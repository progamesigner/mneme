import type { JobModule, JobRules, Severity, Span } from "./finding";
import { tinctureGoal } from "./tincture";
import { uptimeAfterOpener } from "./uptime";

// Opener grace in GCDs: Power Surge comes from the second GCD of the opener.
const OPENER_GCDS = 2;

const POWER_SURGE = 2720;
const LIFE_SURGE = 116;
const _MEDICATED = 49;
const COERTHAN_TORMENT = 16477;
// xivanalysis drg/modules/Buffs.tsx BAD_LIFE_SURGE_CONSUMERS: True Thrust, Raiden Thrust, Vorpal Thrust, Lance Barrage,
// Disembowel, Spiral Blow, Piercing Talon, Doom Spike, Sonic Thrust.
const BAD_CONSUMERS = [75, 16479, 78, 36954, 87, 36955, 90, 86, 7397];
const MIN_COT_HITS = 3;

// Buffs.tsx checklist: Power Surge uptime. xivanalysis leaves the Rule target at the default 95%; we measure over active time.
export const powerSurge: JobModule = (input) =>
  uptimeAfterOpener(input, OPENER_GCDS * input.gcdMs, {
    job: "DRG",
    key: "job.DRG.powerSurge",
    statuses: [POWER_SURGE],
    target: 95,
    source: "drg/modules/Buffs.tsx",
  });

const inside = (spans: readonly Span[], t: number) =>
  spans.some(([a, b]) => a <= t && t <= b);

// Buffs.tsx Life Surge suggestion: a GCD under Life Surge that is on the bad list, or Coerthan Torment with fewer than
// three targets hit. The count tiers (1 minor, 2 medium, 4 major) are xivanalysis's.
export const lifeSurge: JobModule = (input) => {
  const spans = input.row.effects
    .filter((e) => e.effectId === LIFE_SURGE)
    .flatMap((e) => e.spans);
  const bad: number[] = [];
  for (const row of input.row.skills) {
    if (row.pet || row.kind !== "gcd") continue;
    row.times.forEach((t, i) => {
      if (!inside(spans, t)) return;
      if (BAD_CONSUMERS.includes(row.actionId)) bad.push(t);
      else if (row.actionId === COERTHAN_TORMENT) {
        const hits = row.enemies[i]?.length ?? 0;
        if (hits > 0 && hits < MIN_COT_HITS) bad.push(t);
      }
    });
  }
  bad.sort((a, b) => a - b);
  const goal = {
    job: "DRG",
    key: "job.DRG.lifeSurge",
    actual: bad.length,
    target: 0,
    unit: "count" as const,
    higherIsBetter: false,
    confidence: "verified" as const,
    source: "drg/modules/Buffs.tsx",
  };
  if (bad.length === 0) return { goals: [goal], findings: [] };
  const severity: Severity =
    bad.length >= 4 ? "major" : bad.length >= 2 ? "medium" : "minor";
  return {
    goals: [goal],
    findings: [
      {
        job: "DRG",
        key: "job.DRG.lifeSurge",
        severity,
        confidence: "verified",
        fromMs: bad[0] ?? 0,
        toMs: bad.at(-1) ?? 0,
        evidence: bad,
        impact: bad.length,
        params: { bad: bad.length },
        source: "drg/modules/Buffs.tsx",
      },
    ],
  };
};

export const tincture: JobModule = (input) => tinctureGoal(input, "DRG");

export const DRG: JobRules = {
  modules: [powerSurge, lifeSurge, tincture],
  verified: ["job.DRG.powerSurge", "job.DRG.lifeSurge", "job.DRG.tincture"],
  synced: [
    [powerSurge, 70],
    // Sonic Thrust, a bad use at level 100, is the best area skill until Coerthan Torment.
    [lifeSurge, 72],
    [tincture, 70],
  ],
};
