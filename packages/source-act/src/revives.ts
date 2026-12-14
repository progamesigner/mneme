import { END_GRACE_MS } from "@review/combat";
import { type Encounter, scanEncounters } from "./encounters";
import type { ActEventItem } from "./events";
import { timestampMs } from "./time";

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
const isPlayer = (id: number) => Math.floor(id / 0x1000000) === 0x10;

// Shared by playerRevives and summarizeLog. Ids are numbers; a revive counts for the window open at its line
// when stamped in [start, end + END_GRACE_MS].
export function reviveTracker() {
  const raised = new Map<number, { source: number; timeMs: number }>();
  const pending = new Map<number, Revive[]>();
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
      let list = pending.get(windowId);
      if (list === undefined) {
        list = [];
        pending.set(windowId, list);
      }
      list.push(
        Object.freeze({
          player: hex(target),
          timeMs,
          raiser: raise && hex(raise.source),
          raiseMs: raise?.timeMs,
        }),
      );
    },
    close(encounter: Encounter): ReviveWindow | undefined {
      const windowId = encounter.start.lineNumber;
      const list = pending.get(windowId) ?? [];
      pending.delete(windowId);
      const startMs = timestampMs(encounter.start.timestamp);
      const endMs = encounter.end && timestampMs(encounter.end.timestamp);
      if (startMs === undefined || endMs === undefined || endMs <= startMs)
        return undefined;
      const revives = list.filter(
        (r) => r.timeMs >= startMs && r.timeMs <= endMs + END_GRACE_MS,
      );
      if (revives.length === 0) return undefined;
      return Object.freeze({ windowId, revives: Object.freeze(revives) });
    },
  };
}

// Per closed window with a revive: every Transcendent (26, 1A2) put on a player inside it, with the last Raise
// (26, 94) on that player since its last death (25). Rules: docs/architecture.md.
export function* playerRevives(
  items: Iterable<ActEventItem>,
): Generator<ReviveWindow, void, undefined> {
  const tracker = reviveTracker();
  for (const item of scanEncounters(
    items,
    (e) => e.type === "status-add" || e.type === "death",
  )) {
    if (item.type === "pass") {
      const { event } = item;
      if (event.type === "death")
        tracker.death(Number.parseInt(event.targetId, 16));
      else if (event.type === "status-add") {
        const timeMs = timestampMs(event.timestamp);
        if (timeMs === undefined) continue;
        tracker.add(
          timeMs,
          Number.parseInt(event.sourceId, 16),
          Number.parseInt(event.targetId, 16),
          event.effectId,
          item.window?.lineNumber,
        );
      }
    } else if (item.type === "encounter") {
      const window = tracker.close(item.encounter);
      if (window) yield window;
    }
  }
}
