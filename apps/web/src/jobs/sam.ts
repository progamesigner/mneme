import { MIN_LEVEL } from "../level";
import type { Finding, JobModule, JobRules } from "./finding";
import { tinctureGoal } from "./tincture";
import { uptimeAfterOpener } from "./uptime";

// Opener grace in GCDs: Gekko and Kasha are third combo steps.
const OPENER_GCDS = 3;

export const samBuffs: JobModule = (input) => {
  if ((input.row.level ?? 0) < MIN_LEVEL) return { goals: [], findings: [] };
  const results = (
    [
      ["fugetsu", 1298],
      ["fuka", 1299],
    ] as const
  ).map(([key, status]) =>
    uptimeAfterOpener(input, OPENER_GCDS * input.gcdMs, {
      job: "SAM",
      key: `job.SAM.${key}`,
      statuses: [status],
      target: 95,
      source: "sam/modules/Buffs.tsx",
    }),
  );
  return {
    goals: results.flatMap((r) => r.goals),
    findings: results.flatMap((r) => r.findings),
  };
};

export const samSen: JobModule = (input) => {
  if ((input.row.level ?? 0) < MIN_LEVEL) return { goals: [], findings: [] };
  const source = "sam/modules/Sen.tsx";
  const seals = new Map<number, number>();
  const findings: Finding[] = [];
  let generated = 0;
  const events = input.row.skills
    .filter((s) => !s.pet)
    .flatMap((s) =>
      s.times.map((at, i) => ({
        at,
        id: s.actionId,
        combo: s.combo[i],
        hit: s.hit[i],
      })),
    )
    .sort((a, b) => a.at - b.at);
  let deathIndex = 0;
  for (const c of events) {
    while ((input.deaths[deathIndex] ?? Infinity) <= c.at) {
      seals.clear();
      deathIndex++;
    }
    if ([7489, 7488, 36965, 7487, 36966, 7495].includes(c.id)) {
      seals.clear();
      continue;
    }
    const seal =
      c.id === 7480
        ? 0
        : [7481, 7484].includes(c.id)
          ? 1
          : [7482, 7485].includes(c.id)
            ? 2
            : undefined;
    const meikyo = input.row.effects.some(
      (e) =>
        e.effectId === 1233 && e.spans.some(([a, b]) => a <= c.at && c.at <= b),
    );
    if (seal === undefined || !c.hit || (!c.combo && !meikyo)) continue;
    generated++;
    const before = seals.get(seal);
    if (before !== undefined)
      findings.push({
        job: "SAM",
        key: "job.SAM.sen",
        severity: "minor",
        confidence: "verified",
        fromMs: before,
        toMs: c.at,
        evidence: [before, c.at],
        impact: 1,
        params: { wasted: 1, reason: "overwrite" },
        source,
      });
    seals.set(seal, c.at);
  }
  // Death loss is already actionable in death advice; report only avoidable Sen overwrites here.
  return {
    goals: generated
      ? [
          {
            job: "SAM",
            key: "job.SAM.sen",
            actual: generated - findings.length,
            target: generated,
            unit: "count",
            higherIsBetter: true,
            confidence: "verified",
            source,
          },
        ]
      : [],
    findings,
  };
};

export const samTincture: JobModule = (input) => tinctureGoal(input, "SAM");

export const SAM: JobRules = {
  modules: [samBuffs, samSen, samTincture],
  verified: ["job.SAM.fugetsu", "job.SAM.fuka", "job.SAM.sen"],
  synced: [
    [samBuffs, 70],
    [samSen, 70],
    [samTincture, 70],
  ],
};
