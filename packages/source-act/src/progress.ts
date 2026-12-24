import { hex8, isNpc } from "./actors";
import { type ClosedRange, entry, inWindow, type Tracker } from "./windowed";

export type BossProgress = Readonly<{
  windowId: number;
  // The main target: of the enemies hit, the one with the largest max HP on its last line.
  targetId: string;
  // Its name on its first line in the window.
  name: string;
  // HP and max HP on its last line, logged before that line's effect.
  hp: number;
  maxHp: number;
  lineNumber: number;
  // HP per second from the window start, as the last HP logged in that second, carried forward; maxHp before the
  // first. Lines stamped in [start, end + END_GRACE_MS] count, later grace lines in the last second, as the damage
  // series does. Undefined for a window without a valid end.
  curve: readonly number[] | undefined;
  // Every enemy hit with a known HP in the window, as 8 uppercase hex digits, sorted.
  enemies: readonly string[];
}>;

type Seen = {
  readonly id: number;
  readonly name: string;
  hp: number;
  maxHp: number;
  lineNumber: number;
  // Per line.
  readonly samples: { timeMs: number; hp: number }[];
};

// Per window, the last HP of every enemy that a player or a player's pet hit on a 21/22 line with known HP and nonzero
// max HP.
export function progressTracker(): Tracker<BossProgress> {
  // In first-seen order, which breaks ties.
  let seen = new Map<number, Seen>();
  return {
    hit({ caster, target, hp, maxHp, lineNumber, timeMs, targetName }, open) {
      if (!open || caster === 0 || !isNpc(target)) return;
      if (hp === undefined || !maxHp) return;
      const known = entry(seen, target, () => ({
        id: target,
        name: targetName(),
        hp,
        maxHp,
        lineNumber,
        samples: [],
      }));
      known.hp = hp;
      known.maxHp = maxHp;
      known.lineNumber = lineNumber;
      known.samples.push({ timeMs, hp });
    },
    close(range, windowId) {
      const all = [...seen.values()];
      seen = new Map();
      if (all.length === 0) return undefined;
      const best = all.reduce((a, b) => (b.maxHp > a.maxHp ? b : a));
      const { id, name, hp, maxHp, lineNumber } = best;
      return {
        curve: range && curveOf(best, range),
        windowId,
        targetId: hex8(id),
        name,
        hp,
        maxHp,
        lineNumber,
        enemies: all.map((s) => hex8(s.id)).sort(),
      };
    },
  };
}

// The last sample in each second wins because samples are in line order.
function curveOf({ samples, maxHp }: Seen, range: ClosedRange) {
  const { startMs, endMs } = range;
  const count = Math.ceil((endMs - startMs) / 1000);
  const last = new Array<number | undefined>(count).fill(undefined);
  for (const { timeMs, hp } of samples)
    if (inWindow(timeMs, range))
      last[Math.min(count - 1, Math.floor((timeMs - startMs) / 1000))] = hp;
  let hp = maxHp;
  return last.map((v) => {
    hp = v ?? hp;
    return hp;
  });
}
