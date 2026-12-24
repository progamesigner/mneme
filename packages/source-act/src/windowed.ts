import { END_GRACE_MS } from "@review/combat";
import type { Encounter } from "./encounters";
import type { Hit, StatusLine, Tick } from "./readings";
import { timestampMs } from "./time";

export type ClosedRange = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
}>;

// A closed window's range; undefined when it is unterminated or its end is not after its start.
export function closedRange({
  start,
  end,
}: Encounter): ClosedRange | undefined {
  const startMs = timestampMs(start.timestamp);
  const endMs = end && timestampMs(end.timestamp);
  return startMs === undefined || endMs === undefined || endMs <= startMs
    ? undefined
    : { windowId: start.lineNumber, startMs, endMs };
}

// Lines in a window by line number still count only when stamped in [start, end + END_GRACE_MS].
export const inWindow = (timeMs: number, { startMs, endMs }: ClosedRange) =>
  timeMs >= startMs && timeMs <= endMs + END_GRACE_MS;

// One analysis of summarizeLog: it sees each line it has a method for, in and out of windows (open: whether a window
// is open at the line), and gives its result for a window when that closes. Only one window is open at a time, so a
// tracker holds no window ids. Readings are reused for the next line, so a tracker copies what it keeps.
export type Tracker<T> = Readonly<{
  hit?(hit: Hit, open: boolean): void;
  tick?(tick: Tick, open: boolean): void;
  status?(status: StatusLine, open: boolean): void;
  // range is undefined for a window without one, which most analyses skip; their state is reset all the same.
  close(range: ClosedRange | undefined, windowId: number): T | undefined;
}>;

// Items kept in arrival order while a window is open; take gives those stamped in its range and starts afresh.
export function windowList<T extends { readonly timeMs: number }>() {
  let items: T[] = [];
  return {
    push(item: T) {
      items.push(item);
    },
    take(range: ClosedRange | undefined): T[] | undefined {
      const kept = items;
      items = [];
      return range && kept.filter((item) => inWindow(item.timeMs, range));
    },
  };
}

// The value a map holds for a key, made and stored when there is none.
export function entry<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    map.set(key, value);
  }
  return value;
}
