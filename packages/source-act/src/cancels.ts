import type { Encounter } from "./encounters";
import type { Cancel, CastStart } from "./events";
import { timestampMs } from "./time";
import { windowLists } from "./windowed";

export type CastCancel = Readonly<{
  // Id as 8 uppercase hex digits.
  sourceId: string;
  actionId: number;
  actionName: string;
  timeMs: number;
  lineNumber: number;
  // Cast time spent before the cancel: the time since the source's last 20 line of the same action, at most its cast
  // time (xivanalysis Interrupts); 0 without such a line or a cast time.
  missedMs: number;
}>;
export type CancelWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // In line order.
  cancels: readonly CastCancel[];
}>;

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

// For summarizeLog: 23 lines per window, kept when stamped in [startMs, endMs + END_GRACE_MS]. 20 lines are read
// wherever they are, so a cast begun before the window opened still pairs.
export function cancelTracker() {
  const lists = windowLists<CastCancel>();
  // Source id -> its last cast bar, until a cancel uses it.
  const open = new Map<
    string,
    { actionId: number; timeMs: number; castMs: number }
  >();
  return {
    start(event: CastStart) {
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return;
      open.set(normalize(event.sourceId), {
        actionId: event.actionId,
        timeMs,
        castMs: event.castMs ?? 0,
      });
    },
    cancel(event: Cancel, windowId: number | undefined) {
      const timeMs = timestampMs(event.timestamp);
      const sourceId = normalize(event.sourceId);
      const bar = open.get(sourceId);
      open.delete(sourceId);
      if (windowId === undefined || timeMs === undefined) return;
      const paired = bar?.actionId === event.actionId ? bar : undefined;
      lists.push(
        windowId,
        Object.freeze({
          sourceId,
          actionId: event.actionId,
          actionName: event.actionName,
          timeMs,
          lineNumber: event.lineNumber,
          missedMs: paired
            ? Math.max(0, Math.min(timeMs - paired.timeMs, paired.castMs))
            : 0,
        }),
      );
    },
    close(encounter: Encounter): CancelWindow | undefined {
      const w = lists.take(encounter);
      if (w === undefined) return undefined;
      const { windowId, startMs, endMs, items } = w;
      return Object.freeze({
        windowId,
        startMs,
        endMs,
        cancels: Object.freeze(items),
      });
    },
  };
}
