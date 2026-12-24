import { isPlayer } from "./actors";
import { type ClosedRange, type Tracker, windowList } from "./windowed";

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
// In line order.
export type StatusEventWindow = ClosedRange &
  Readonly<{ events: readonly StatusEvent[] }>;

// Players' own status lines per window: procs on themselves, DoTs on enemies.
export function statusEventTracker(): Tracker<StatusEventWindow> {
  const events = windowList<StatusEvent>();
  return {
    status({ add, timeMs, source, target, effectId, duration, count }, open) {
      if (!open || !isPlayer(source)) return;
      const timed = add && duration !== undefined;
      events.push({
        kind: add ? "add" : "remove",
        effectId,
        sourceId: source,
        targetId: target,
        timeMs,
        durationMs: timed ? Math.round(duration * 1000) : undefined,
        count,
      });
    },
    close(range) {
      const kept = events.take(range);
      return range && kept && { ...range, events: kept };
    },
  };
}
