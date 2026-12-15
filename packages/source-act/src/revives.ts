import { isPlayer } from "./actors";
import type { Encounter } from "./encounters";
import { windowLists } from "./windowed";

// Status ids as logged on 26 lines (cactbot's effect ids agree): Raise is put on a dead player by the raiser,
// Transcendent by the game when the player gets up.
export const RAISE_EFFECT = 0x94;
export const TRANSCENDENT_EFFECT = 0x1a2;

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

const hex = (id: number) => id.toString(16).toUpperCase().padStart(8, "0");

// For summarizeLog. Ids are numbers; a revive counts for the window open at its line
// when stamped in [start, end + END_GRACE_MS].
export function reviveTracker() {
  const raised = new Map<number, { source: number; timeMs: number }>();
  const lists = windowLists<Revive>();
  return {
    death(target: number) {
      raised.delete(target);
    },
    add(
      timeMs: number,
      source: number,
      target: number,
      effectId: number,
      windowId: number | undefined,
    ) {
      if (!isPlayer(target)) return;
      if (effectId === RAISE_EFFECT) {
        raised.set(target, { source, timeMs });
        return;
      }
      if (effectId !== TRANSCENDENT_EFFECT) return;
      const raise = raised.get(target);
      raised.delete(target);
      if (windowId === undefined) return;
      lists.push(
        windowId,
        Object.freeze({
          player: hex(target),
          timeMs,
          raiser: raise && hex(raise.source),
          raiseMs: raise?.timeMs,
        }),
      );
    },
    close(encounter: Encounter): ReviveWindow | undefined {
      const w = lists.take(encounter);
      if (!w?.items.length) return undefined;
      return Object.freeze({
        windowId: w.windowId,
        revives: Object.freeze(w.items),
      });
    },
  };
}
