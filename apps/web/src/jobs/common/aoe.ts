import { jobKnown, type Patch, since } from "../../patch";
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

// Painflare pays off from 3 targets again since 7.5 (smn/modules/MultiHitSkills.ts).
const PAINFLARE = 3578;
// Actions with another minimum before 7.3: the version that changed it and the minimum until then (each job's
// AoEUsages or MultiHitSkills module).
const BEFORE: ReadonlyMap<number, readonly [Patch, number]> = new Map([
  [16499, ["7.3", 2]], // Bioblaster
  [25826, ["7.3", 3]], // Tri-disaster
  [PAINFLARE, ["7.2", 3]],
  [7422, ["7.2", 3]], // Foul
  [25872, ["7.2", 3]], // Gravity II
  [162, ["7.1", 3]], // Flare
]);
const minTargetsOf = (job: string, actionId: number, patch?: Patch) => {
  if (actionId === PAINFLARE && since(patch, "7.5")) return 3;
  const [until, least] = BEFORE.get(actionId) ?? [];
  return until && !since(patch, until)
    ? least
    : AOE_ACTIONS[job]?.find(([id]) => id === actionId)?.[1];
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
  if (
    !AOE_ACTIONS[job] ||
    (input.row.level ?? 0) < 100 ||
    !jobKnown(job, input.window.patch)
  )
    return { goals: [], findings: [] };
  const source = `${job.toLowerCase()}/modules/${SOURCES[job]}`;
  // One finding per action: its short casts as evidence, so a panel lists each skill once.
  const bad = new Map<
    number,
    { times: number[]; maxTargets: number; minTargets: number }
  >();
  let total = 0;
  let misses = 0;
  for (const skill of input.row.skills) {
    const minTargets = minTargetsOf(job, skill.actionId, input.window.patch);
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
      misses++;
      const entry = bad.get(skill.actionId) ?? {
        times: [],
        maxTargets: 0,
        minTargets,
      };
      entry.times.push(at);
      entry.maxTargets = Math.max(entry.maxTargets, targets);
      bad.set(skill.actionId, entry);
    }
  }
  const severity = misses >= 7 ? "major" : misses >= 4 ? "medium" : "minor";
  const findings: Finding[] = [...bad].map(([actionId, e]) => {
    const times = e.times.sort((x, y) => x - y);
    return {
      job,
      key: "common.aoe.usage",
      severity,
      confidence: "verified",
      fromMs: times[0] ?? 0,
      toMs: times[times.length - 1] ?? 0,
      evidence: times,
      impact: times.length,
      params: {
        actionId,
        count: times.length,
        maxTargets: e.maxTargets,
        minTargets: e.minTargets,
      },
      source,
    };
  });
  return {
    goals: [
      {
        job,
        key: "common.aoe.usage",
        actual: total - misses,
        target: total,
        unit: "count",
        higherIsBetter: true,
        confidence: "verified",
        source,
      },
    ],
    findings,
  };
};

export const aoe: JobRules = {
  modules: [aoeUsage],
  verified: ["common.aoe.usage"],
};
