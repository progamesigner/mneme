import { isPlayer } from "./actors";
import type { Encounter } from "./encounters";
import { windowLists } from "./windowed";

// One 26 (add) or 30 (remove) line whose source is a player, on any target. Ids are numbers; duration in ms,
// undefined when the line has none; count is the line's count field (stacks for some statuses).
export type StatusEvent = Readonly<{
  kind: "add" | "remove";
  effectId: number;
  sourceId: number;
  targetId: number;
  timeMs: number;
  durationMs: number | undefined;
  count: number;
}>;
export type StatusEventWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // In line order.
  events: readonly StatusEvent[];
}>;

// For summarizeLog: players' own status lines per window (procs on themselves, DoTs on enemies), kept when stamped
// in [startMs, endMs + END_GRACE_MS] like the other per-window lists.
export function statusEventTracker() {
  const lists = windowLists<StatusEvent>();
  const push = (windowId: number | undefined, event: StatusEvent) => {
    if (windowId === undefined || !isPlayer(event.sourceId)) return;
    lists.push(windowId, Object.freeze(event));
  };
  return {
    // A 26 line; duration in seconds, undefined when the line has none.
    add(
      timeMs: number,
      sourceId: number,
      targetId: number,
      effectId: number,
      duration: number | undefined,
      count: number,
      windowId: number | undefined,
    ) {
      push(windowId, {
        kind: "add",
        effectId,
        sourceId,
        targetId,
        timeMs,
        durationMs:
          duration === undefined ? undefined : Math.round(duration * 1000),
        count,
      });
    },
    // A 30 line.
    remove(
      timeMs: number,
      sourceId: number,
      targetId: number,
      effectId: number,
      count: number,
      windowId: number | undefined,
    ) {
      push(windowId, {
        kind: "remove",
        effectId,
        sourceId,
        targetId,
        timeMs,
        durationMs: undefined,
        count,
      });
    },
    close(encounter: Encounter): StatusEventWindow | undefined {
      const w = lists.take(encounter);
      if (w === undefined) return undefined;
      const { windowId, startMs, endMs, items } = w;
      return Object.freeze({
        windowId,
        startMs,
        endMs,
        events: Object.freeze(items),
      });
    },
  };
}
