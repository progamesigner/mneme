import { LEVEL_ROWS } from "./level-data";
import { type Patch, since } from "./patch";

export const MAX_LEVEL = 100;
// The lowest synced level the rules were worked out for, that of the lowest ultimates; under it more skills and
// gauges differ, so nothing is judged there.
export const MIN_LEVEL = 70;

const levels = new Map(
  LEVEL_ROWS.trim()
    .split("\n")
    .flatMap((line) => {
      const [level = 0, ...ids] = line.split(" ").map(Number);
      return ids.map((id) => [id, level] as const);
    }),
);
// Dark Missionary was learned at 76 until 7.1 (66 since).
const DARK_MISSIONARY = 16471;

// Whether a player synced to a level has the action; an action without a level (0 in the game's table) counts.
export const learned = (
  actionId: number,
  level = MAX_LEVEL,
  patch?: Patch,
): boolean =>
  (actionId === DARK_MISSIONARY && !since(patch, "7.1")
    ? 76
    : (levels.get(actionId) ?? 0)) <= level;
