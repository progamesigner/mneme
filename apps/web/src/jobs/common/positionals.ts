import { jobKnown } from "../../patch";
import type { Finding, JobModule, JobRules } from "../finding";

const SOURCE = "core/modules/Positionals.tsx";
// xivanalysis 7.3 Positionals action lists; combo-only floor(100 * (1 - base / combo)).
const ACTIONS: Readonly<
  Record<string, Readonly<Record<number, readonly number[]>>>
> = {
  DRG: { 25772: [0, 53], 3554: [0, 53], 3556: [0, 53] },
  SAM: { 7481: [0, 56], 7482: [0, 56] },
  MNK: { 66: [0], 56: [0], 36947: [0] },
  NIN: { 3563: [0, 47], 2258: [0], 2255: [0, 47] },
  // Base modifiers are not bonuses: unenhanced RPR 10% hits occur even under True North.
  RPR: { 24382: [0], 24383: [0], 36970: [0], 36971: [0] },
  // Venom changes the base: 120/340 without it, 200/440 with it (7.05 layer).
  VPR: {
    34613: [0, 64, 54],
    34612: [0, 64, 54],
    34611: [0, 64, 54],
    34610: [0, 64, 54],
    34622: [0],
    34621: [0],
  },
};

const missedPositionals: JobModule = (input) => {
  const job = input.row.abbreviation;
  const actions = ACTIONS[job];
  if (!actions || input.row.level !== 100 || !jobKnown(job, input.window.patch))
    return { goals: [], findings: [] };
  let total = 0;
  let missed = 0;
  const missing: number[] = [];
  const findings: Finding[] = [];
  for (const skill of input.row.skills) {
    const misses = actions[skill.actionId];
    if (skill.pet || !misses) continue;
    let counted = 0;
    const evidence: number[] = [];
    for (const [i, at] of skill.times.entries()) {
      if (
        !skill.hit[i] ||
        !input.active.some(
          ([a, b]) =>
            at >= a && (at < b || (at === b && b === input.durationMs)),
        )
      )
        continue;
      const bonus = skill.bonusPercent?.[i];
      if (bonus === undefined || bonus < 0 || bonus >= 100) {
        missing.push(at);
        continue;
      }
      counted++;
      if (misses.includes(bonus)) evidence.push(at);
    }
    total += counted;
    missed += evidence.length;
    if (evidence.length)
      findings.push({
        job,
        key: "common.positionals.missed",
        severity: "minor",
        confidence: "verified",
        fromMs: evidence[0] as number,
        toMs: evidence[evidence.length - 1] as number,
        evidence,
        impact: evidence.length,
        params: {
          actionId: skill.actionId,
          missed: evidence.length,
          total: counted,
        },
        source: SOURCE,
      });
  }
  if (missing.length)
    findings.push({
      job,
      key: "common.positionals.missing",
      severity: "minor",
      confidence: "missing",
      fromMs: Math.min(...missing),
      toMs: Math.max(...missing),
      evidence: missing,
      impact: 0,
      params: { missing: "damage bonusPercent", count: missing.length },
      source: SOURCE,
    });
  return {
    goals: total
      ? [
          {
            job,
            key: "common.positionals.hit",
            actual: ((total - missed) / total) * 100,
            target: 100,
            unit: "percent",
            higherIsBetter: true,
            confidence: "verified",
            source: SOURCE,
          },
        ]
      : [],
    findings,
  };
};

export const positionals: JobRules = {
  modules: [missedPositionals],
  verified: ["common.positionals.hit", "common.positionals.missed"],
};
