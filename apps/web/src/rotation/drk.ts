import type { OwnStatus, SkillRow } from "../report";

const SCORN = 3837;
// Level 100 Esteem actions; the first three may stand in for one another (EQUIVALENT_ACTIONS).
const ABYSSAL_DRAIN = 17904;
const EDGE_OF_SHADOW = 17908;
const BLOODSPILLER = 17909;
const SHADOWBRINGER = 25881;
const DISESTEEM = 36933;
export const ESTEEM_ACTIONS = [
  ABYSSAL_DRAIN,
  SHADOWBRINGER,
  EDGE_OF_SHADOW,
  BLOODSPILLER,
  DISESTEEM,
];
const EQUIVALENT = [ABYSSAL_DRAIN, EDGE_OF_SHADOW, BLOODSPILLER, 17907, 17915];

export type EsteemWindow = Readonly<{
  start: number;
  end: number;
  // Uses of each ESTEEM_ACTIONS entry, in that order.
  uses: readonly number[];
  // EsteemUsageEvaluator: every action once, or a missing equivalent made up by an extra one.
  full: boolean;
}>;

// xivanalysis DRK EsteemWindow at level 100: each Scorn on the player opens a window until the next one or the
// pull end; it holds every pet action in between.
export function esteemWindows(
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  durationMs: number,
): readonly EsteemWindow[] {
  const starts = statuses
    .filter((s) => s.self && s.kind === "add" && s.effectId === SCORN)
    .map((s) => s.at)
    .sort((a, b) => a - b);
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? durationMs;
    const count = (id: number) =>
      skills
        .filter((s) => s.pet && s.actionId === id)
        .flatMap((s) => s.times)
        .filter((at) => at >= start && at < end).length;
    const uses = ESTEEM_ACTIONS.map(count);
    let full = true;
    let required = 0;
    ESTEEM_ACTIONS.forEach((id, k) => {
      const n = uses[k] ?? 0;
      if (n === 0) {
        if (EQUIVALENT.includes(id)) required++;
        else full = false;
      }
      if (n > 1) {
        if (EQUIVALENT.includes(id)) required -= n - 1;
        else full = false;
      }
    });
    return Object.freeze({
      start,
      end,
      uses: Object.freeze(uses),
      full: full && required <= 0,
    });
  });
}
