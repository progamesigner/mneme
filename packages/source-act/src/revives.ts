import { hex8, isPlayer } from "./actors";
import { type Tracker, windowList } from "./windowed";

// Status ids as logged on 26 lines (cactbot's effect ids agree): Raise is put on a dead player by the raiser,
// Transcendent by the game when the player gets up.
const RAISE = 0x94;
const TRANSCENDENT = 0x1a2;

export type Revive = Readonly<{
  // Ids as 8 uppercase hex digits.
  player: string;
  timeMs: number;
  // The source of the last Raise on the player since its last death; undefined when there was none.
  raiser: string | undefined;
  raiseMs: number | undefined;
}>;
export type ReviveWindow = Readonly<{
  windowId: number;
  // In line order.
  revives: readonly Revive[];
}>;

export function reviveTracker() {
  const raised = new Map<number, { raiser: string; raiseMs: number }>();
  const revives = windowList<Revive>();
  return {
    death(target: number) {
      raised.delete(target);
    },
    status({ add, timeMs, source, target, effectId }, open) {
      if (!add || !isPlayer(target)) return;
      if (effectId === RAISE)
        raised.set(target, { raiser: hex8(source), raiseMs: timeMs });
      if (effectId !== TRANSCENDENT) return;
      const { raiser, raiseMs } = raised.get(target) ?? {};
      raised.delete(target);
      if (open) revives.push({ player: hex8(target), timeMs, raiser, raiseMs });
    },
    close(range, windowId): ReviveWindow | undefined {
      const kept = revives.take(range);
      return kept?.length ? { windowId, revives: kept } : undefined;
    },
  } satisfies Tracker<ReviveWindow> & { death(target: number): void };
}
