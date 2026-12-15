import { END_GRACE_MS } from "@review/combat";
import type { Encounter } from "./encounters";
import { timestampMs } from "./time";

export type ClosedRange = Readonly<{ startMs: number; endMs: number }>;

// A closed window's range; undefined when it is unterminated or its end is not after its start.
export function closedRange(encounter: Encounter): ClosedRange | undefined {
  const startMs = timestampMs(encounter.start.timestamp);
  const endMs = encounter.end && timestampMs(encounter.end.timestamp);
  if (startMs === undefined || endMs === undefined || endMs <= startMs)
    return undefined;
  return { startMs, endMs };
}

// Lines owned by a window by line number still count only when stamped in [start, end + END_GRACE_MS].
export const inWindow = (timeMs: number, { startMs, endMs }: ClosedRange) =>
  timeMs >= startMs && timeMs <= endMs + END_GRACE_MS;

// Items kept per open window in arrival order; take returns a closed window's items that are in range.
export function windowLists<T extends { readonly timeMs: number }>() {
  const pending = new Map<number, T[]>();
  return {
    push(windowId: number, item: T) {
      const list = pending.get(windowId);
      if (list === undefined) pending.set(windowId, [item]);
      else list.push(item);
    },
    take(encounter: Encounter) {
      const windowId = encounter.start.lineNumber;
      const list = pending.get(windowId) ?? [];
      pending.delete(windowId);
      const range = closedRange(encounter);
      if (range === undefined) return undefined;
      const items = list.filter((item) => inWindow(item.timeMs, range));
      return { windowId, ...range, items };
    },
  };
}
