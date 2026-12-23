import { MIN_LEVEL } from "../level";
import { ownCasts } from "../rotation/windows";
import type { Finding, Goal, JobInput, JobModule, JobRules } from "./finding";
import { uptimeAfterOpener } from "./uptime";

// Opener grace in GCDs: the buffs come from second and third opener GCDs.
const OPENER_GCDS = 3;

export const vprBuffs: JobModule = (input) => {
  if ((input.row.level ?? 0) < MIN_LEVEL) return { goals: [], findings: [] };
  const results = (
    [
      ["huntersInstinct", 3668],
      ["swiftscaled", 3669],
    ] as const
  ).map(([key, status]) =>
    uptimeAfterOpener(input, OPENER_GCDS * input.gcdMs, {
      job: "VPR",
      key: `job.VPR.${key}`,
      statuses: [status],
      target: 95,
      source: "vpr/modules/Buffs.tsx",
    }),
  );
  return {
    goals: results.flatMap((r) => r.goals),
    findings: results.flatMap((r) => r.findings),
  };
};

type Chain = Readonly<{
  grants: readonly number[];
  follows: readonly number[];
  gcds: number;
}>;
function followups(
  input: JobInput,
  chains: readonly Chain[],
  module: string,
  prefix: string,
) {
  const goals: Goal[] = [],
    findings: Finding[] = [];
  if ((input.row.level ?? 0) < 100) return { goals, findings };
  const casts = ownCasts(input.row.skills);
  const counts = new Map<number, { actual: number; target: number }>();
  for (let i = 0; i < casts.length; i++) {
    const c = casts[i];
    if (!c) continue;
    for (const chain of chains) {
      if (!chain.grants.includes(c.actionId)) continue;
      const horizon = c.at + chain.gcds * input.gcdMs;
      // Count complete active opportunities; leave out death, downtime and the pull end.
      if (!input.active.some(([a, b]) => a <= c.at && horizon <= b)) continue;
      let end = Math.min(input.durationMs, c.at + 30000);
      const seen = new Map<number, number>();
      let replaced = false;
      for (const n of casts.slice(i + 1)) {
        if (n.at > end) break;
        if (n.gcd && !chain.follows.includes(n.actionId)) {
          end = n.at;
          replaced = true;
          break;
        }
        if (chain.follows.includes(n.actionId)) seen.set(n.actionId, n.at);
      }
      for (const id of chain.follows) {
        const count = counts.get(id) ?? { actual: 0, target: 0 };
        count.target++;
        if (seen.has(id)) count.actual++;
        else
          findings.push({
            job: "VPR",
            key: `job.VPR.${prefix}${id}`,
            severity: "medium",
            confidence: "verified",
            fromMs: c.at,
            toMs: end,
            evidence: replaced ? [c.at, end] : [c.at],
            impact: 1,
            params: { action: id, missed: 1 },
            source: `vpr/modules/${module}.tsx`,
          });
        counts.set(id, count);
      }
    }
  }
  for (const [id, n] of counts)
    goals.push({
      job: "VPR",
      key: `job.VPR.${prefix}${id}`,
      actual: n.actual,
      target: n.target,
      unit: "count",
      higherIsBetter: true,
      confidence: "verified",
      source: `vpr/modules/${module}.tsx`,
    });
  return { goals, findings };
}

// Unlike whole-pull counters, match each follow-up before an incompatible GCD can replace it.
export const vprTail: JobModule = (input) =>
  followups(
    input,
    [
      { grants: [34610, 34611, 34612, 34613], follows: [34634], gcds: 1 },
      { grants: [34618, 34619], follows: [34635], gcds: 1 },
      ...[34627, 34628, 34629, 34630].map((id, i) => ({
        grants: [id],
        follows: [34640 + i],
        gcds: 1,
      })),
    ],
    "SerpentsTail",
    "tail",
  );

export const vprVices: JobModule = (input) =>
  followups(
    input,
    [
      { grants: [34620], follows: [34621, 34622], gcds: 2 },
      { grants: [34623], follows: [34624, 34625], gcds: 2 },
      { grants: [34621, 34622], follows: [34636, 34637], gcds: 1 },
      { grants: [34624, 34625], follows: [34638, 34639], gcds: 1 },
    ],
    "Vices",
    "vice",
  );

export const VPR: JobRules = {
  modules: [vprBuffs, vprTail, vprVices],
  verified: [],
  synced: [[vprBuffs, 70]],
};
