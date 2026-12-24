import { deepFreeze } from "@review/source-act";
import { petCasts } from "../own";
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
const EQUIVALENT = [ABYSSAL_DRAIN, EDGE_OF_SHADOW, BLOODSPILLER];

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
  return deepFreeze(
    starts.map((start, i) => {
      const end = starts[i + 1] ?? durationMs;
      const inside = petCasts(skills).filter(
        (c) => c.at >= start && c.at < end,
      );
      const uses = ESTEEM_ACTIONS.map(
        (id) => inside.filter((c) => c.id === id).length,
      );
      const standIns = uses.filter((_, k) =>
        EQUIVALENT.includes(ESTEEM_ACTIONS[k] ?? 0),
      );
      const full =
        uses.every(
          (n, k) => n === 1 || EQUIVALENT.includes(ESTEEM_ACTIONS[k] ?? 0),
        ) && standIns.reduce((sum, n) => sum + n, 0) >= standIns.length;
      return { start, end, uses, full };
    }),
  );
}
