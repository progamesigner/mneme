import type { Finding, JobModule, JobRules } from "../finding";

// xivanalysis job overrides, patch 7.3: [AoE action, minimum enemy targets].
// Only combo starters are checked where upstream allows finishing an existing AoE combo.
export const AOE_ACTIONS: Readonly<
  Record<string, readonly (readonly [number, number])[]>
> = {
  AST: [[25872, 2]],
  BLM: [
    [7422, 2],
    [162, 2],
    [7420, 2],
    [36987, 2],
    [25793, 3],
    [25795, 3],
    [147, 4],
    [25794, 3],
    [159, 3],
  ],
  BRD: [
    [106, 2],
    [25783, 2],
    [16494, 2],
    [117, 2],
  ],
  DNC: [
    [15993, 2],
    [15995, 2],
    [15996, 2],
  ],
  DRK: [
    [16469, 3],
    [7391, 3],
    [36931, 3],
    [3641, 3],
    [3621, 3],
  ],
  GNB: [
    [16141, 2],
    [16163, 2],
  ],
  MCH: [
    [16499, 3],
    [16497, 4],
    [25786, 4],
  ],
  MNK: [
    [25767, 4],
    [16473, 4],
    [70, 4],
    [16474, 3],
  ],
  PCT: [
    [34656, 3],
    [34657, 3],
    [34658, 3],
    [34659, 3],
    [34660, 3],
    [34661, 3],
  ],
  RPR: [
    [24376, 4],
    [24381, 3],
    [24379, 3],
    [24392, 3],
    [24384, 3],
    [36972, 4],
    [24400, 3],
    [24397, 3],
  ],
  SGE: [[37032, 3]],
  SMN: [
    [25826, 4],
    [16510, 2],
    [3578, 4],
    [25821, 3],
    [16515, 3],
    [36995, 3],
    [25832, 3],
    [25833, 3],
    [25834, 3],
  ],
  VPR: [
    [34614, 3],
    [34615, 3],
    [34623, 3],
  ],
  WAR: [
    [16463, 3],
    [3550, 3],
    [41, 2],
  ],
};

const SOURCES: Readonly<Record<string, string>> = {
  AST: "AoEUsages.tsx",
  BLM: "AoEUsages.ts",
  BRD: "MultiHitSkills.ts",
  DNC: "AoEUsages.ts",
  DRK: "MultiHitSkills.ts",
  GNB: "AoE.ts",
  MCH: "MultiHitSkills.ts",
  MNK: "AoE.tsx",
  PCT: "AoEUsages.ts",
  RPR: "AoE.ts",
  SGE: "AoEUsages.ts",
  SMN: "MultiHitSkills.ts",
  VPR: "AoEChecker.tsx",
  WAR: "AoE.ts",
};

export const aoeUsage: JobModule = (input) => {
  const job = input.row.abbreviation;
  const actions = AOE_ACTIONS[job];
  if (!actions || (input.row.level ?? 0) < 100)
    return { goals: [], findings: [] };
  const source = `${job.toLowerCase()}/modules/${SOURCES[job]}`;
  const findings: Finding[] = [];
  let total = 0;
  for (const skill of input.row.skills) {
    const minTargets = actions.find(([id]) => id === skill.actionId)?.[1];
    if (skill.pet || minTargets === undefined) continue;
    for (const [i, at] of skill.times.entries()) {
      const targets = skill.enemies[i]?.length ?? 0;
      // Exclude downtime/death and casts without a landed enemy hit; no inferred nearby enemies.
      if (
        !skill.hit[i] ||
        targets === 0 ||
        !input.active.some(([a, b]) => a <= at && at < b)
      )
        continue;
      total++;
      if (targets >= minTargets) continue;
      findings.push({
        job,
        key: "common.aoe.usage",
        severity: "minor",
        confidence: "verified",
        fromMs: at,
        toMs: at,
        evidence: [at],
        impact: 0,
        params: { actionId: skill.actionId, targets, minTargets },
        source,
      });
    }
  }
  const severity =
    findings.length >= 7 ? "major" : findings.length >= 4 ? "medium" : "minor";
  return {
    goals: [
      {
        job,
        key: "common.aoe.usage",
        actual: total - findings.length,
        target: total,
        unit: "count",
        higherIsBetter: true,
        confidence: "verified",
        source,
      },
    ],
    findings: findings
      .sort((a, b) => a.fromMs - b.fromMs)
      .map((f) => ({ ...f, severity })),
  };
};

export const aoe: JobRules = {
  modules: [aoeUsage],
  verified: ["common.aoe.usage"],
};
