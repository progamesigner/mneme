import { END_GRACE_MS } from "@review/combat";
import { type Encounter, scanEncounters } from "./encounters";
import type { ActEventItem, CastStart } from "./events";
import { timestampMs } from "./time";

export type CastBar = Readonly<{
  // Ids as 8 uppercase hex digits; names as logged.
  sourceId: string;
  sourceName: string;
  actionId: number;
  actionName: string;
  targetId: string;
  timeMs: number;
  castMs: number | undefined;
  lineNumber: number;
}>;
export type CastBarWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // In line order.
  bars: readonly CastBar[];
}>;

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

// Shared by castBars and summarizeLog: 20 lines per window, kept when stamped in [startMs, endMs + END_GRACE_MS].
export function castBarTracker() {
  const pending = new Map<number, CastBar[]>();
  return {
    start(event: CastStart, windowId: number | undefined) {
      if (windowId === undefined) return;
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return;
      let list = pending.get(windowId);
      if (list === undefined) {
        list = [];
        pending.set(windowId, list);
      }
      list.push(
        Object.freeze({
          sourceId: normalize(event.sourceId),
          sourceName: event.sourceName,
          actionId: event.actionId,
          actionName: event.actionName,
          targetId: normalize(event.targetId),
          timeMs,
          castMs: event.castMs,
          lineNumber: event.lineNumber,
        }),
      );
    },
    close(encounter: Encounter): CastBarWindow | undefined {
      const windowId = encounter.start.lineNumber;
      const list = pending.get(windowId) ?? [];
      pending.delete(windowId);
      const startMs = timestampMs(encounter.start.timestamp);
      const endMs = encounter.end && timestampMs(encounter.end.timestamp);
      if (startMs === undefined || endMs === undefined || endMs <= startMs)
        return undefined;
      return Object.freeze({
        windowId,
        startMs,
        endMs,
        bars: Object.freeze(
          list.filter(
            (b) => b.timeMs >= startMs && b.timeMs <= endMs + END_GRACE_MS,
          ),
        ),
      });
    },
  };
}

// Per closed window: every 20 (cast bar start) line inside it by line and stamped in [startMs, endMs + END_GRACE_MS],
// from any source. Windows that are unterminated or whose end is not after their start are skipped.
export function* castBars(
  items: Iterable<ActEventItem>,
): Generator<CastBarWindow, void, undefined> {
  const tracker = castBarTracker();
  for (const item of scanEncounters(items, (e) => e.type === "cast-start")) {
    if (item.type === "pass") {
      if (item.event.type === "cast-start")
        tracker.start(item.event, item.window?.lineNumber);
    } else if (item.type === "encounter") {
      const window = tracker.close(item.encounter);
      if (window) yield window;
    }
  }
}
