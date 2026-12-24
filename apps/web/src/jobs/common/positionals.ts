import { jobKnown } from "../../patch";
import type { Finding, JobModule, JobRules } from "../finding";
import { activeAt, NONE, rule } from "../kit";

const SOURCE = "core/modules/Positionals.tsx";
// xivanalysis 7.3 Positionals action lists: the damage bonuses (percent) that mean the positional was missed; combo-only
// floor(100 * (1 - base / combo)). Base modifiers are not bonuses: unenhanced RPR 10% hits occur even under True North.
// VPR's venom changes the base: 120/340 without it, 200/440 with it (7.05 layer).
type Misses = Readonly<Record<number, readonly number[]>>;
const every = (ids: readonly number[], ...misses: number[]): Misses =>
  Object.fromEntries(ids.map((id) => [id, misses]));
const ACTIONS: Readonly<Record<string, Misses>> = {
  DRG: every([25772, 3554, 3556], 0, 53),
  SAM: every([7481, 7482], 0, 56),
  MNK: every([66, 56, 36947], 0),
  NIN: { ...every([3563, 2255], 0, 47), ...every([2258], 0) },
  RPR: every([24382, 24383, 36970, 36971], 0),
  VPR: {
    ...every([34613, 34612, 34611, 34610], 0, 64, 54),
    ...every([34622, 34621], 0),
  },
};

const missedPositionals: JobModule = (i) => {
  const job = i.row.abbreviation;
  const actions = ACTIONS[job];
  if (!actions || i.row.level !== 100 || !jobKnown(job, i.window.patch))
    return NONE;
  const of = (name: string) => rule(job, `common.positionals.${name}`, SOURCE);
  let total = 0;
  let missed = 0;
  const unread: number[] = [];
  const findings: Finding[] = [];
  for (const skill of i.row.skills) {
    const misses = actions[skill.actionId];
    if (skill.pet || !misses) continue;
    const bad: number[] = [];
    let counted = 0;
    skill.times.forEach((at, n) => {
      // The cast that ends the pull counts too.
      const inPull =
        activeAt(i, at) || (at === i.durationMs && i.active.at(-1)?.[1] === at);
      if (!skill.hit[n] || !inPull) return;
      const bonus = skill.bonusPercent?.[n] ?? -1;
      if (bonus < 0 || bonus >= 100) {
        unread.push(at);
        return;
      }
      counted++;
      if (misses.includes(bonus)) bad.push(at);
    });
    total += counted;
    missed += bad.length;
    findings.push(
      ...of("missed").moments("minor", bad, {
        actionId: skill.actionId,
        missed: bad.length,
        total: counted,
      }),
    );
  }
  findings.push(
    ...of("missing").moments(
      "minor",
      unread,
      { missing: "damage bonusPercent", count: unread.length },
      {
        fromMs: Math.min(...unread),
        toMs: Math.max(...unread),
        confidence: "missing",
        impact: 0,
      },
    ),
  );
  return {
    goals: total ? [of("hit").percent(total - missed, total)] : [],
    findings,
  };
};

export const positionals: JobRules = {
  modules: [missedPositionals],
  verified: ["common.positionals.hit", "common.positionals.missed"],
};
