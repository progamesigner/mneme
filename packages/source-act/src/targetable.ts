import { END_GRACE_MS } from "@review/combat";
import { type Encounter, scanEncounters } from "./encounters";
import type { ActEventItem, Targetable } from "./events";
import { timestampMs } from "./time";

export type TargetToggle = Readonly<{
  // 8 uppercase hex digits; only targets with the 40 prefix are kept.
  targetId: string;
  targetName: string;
  targetable: boolean;
  timeMs: number;
  lineNumber: number;
}>;
export type TargetableWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // In line order.
  toggles: readonly TargetToggle[];
}>;

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

// Shared by targetability and summarizeLog: 34 lines on a 40-prefix target per window, kept when stamped in
// [startMs, endMs + END_GRACE_MS].
export function targetableTracker() {
  const pending = new Map<number, TargetToggle[]>();
  return {
    toggle(event: Targetable, windowId: number | undefined) {
      if (windowId === undefined) return;
      const targetId = normalize(event.targetId);
      if (!targetId.startsWith("40")) return;
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return;
      let list = pending.get(windowId);
      if (list === undefined) {
        list = [];
        pending.set(windowId, list);
      }
      list.push(
        Object.freeze({
          targetId,
          targetName: event.targetName,
          targetable: event.targetable,
          timeMs,
          lineNumber: event.lineNumber,
        }),
      );
    },
    close(encounter: Encounter): TargetableWindow | undefined {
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
        toggles: Object.freeze(
          list.filter(
            (t) => t.timeMs >= startMs && t.timeMs <= endMs + END_GRACE_MS,
          ),
        ),
      });
    },
  };
}

// Per closed window: every 34 line on a 40-prefix target inside it by line and stamped in
// [startMs, endMs + END_GRACE_MS]. Windows that are unterminated or whose end is not after their start are skipped.
export function* targetability(
  items: Iterable<ActEventItem>,
): Generator<TargetableWindow, void, undefined> {
  const tracker = targetableTracker();
  for (const item of scanEncounters(items, (e) => e.type === "targetable")) {
    if (item.type === "pass") {
      if (item.event.type === "targetable")
        tracker.toggle(item.event, item.window?.lineNumber);
    } else if (item.type === "encounter") {
      const window = tracker.close(item.encounter);
      if (window) yield window;
    }
  }
}

// Spans of [startMs, endMs] in which none of the enemies can be targeted. An enemy counts as targetable unless a 34 line
// says otherwise; if its first toggle in the window makes it targetable, it was not targetable before. No enemies: none.
export function downtimeSpans(
  toggles: readonly TargetToggle[],
  enemies: readonly string[],
  startMs: number,
  endMs: number,
): readonly (readonly [number, number])[] {
  if (enemies.length === 0) return Object.freeze([]);
  const wanted = new Set(enemies);
  const state = new Map<string, boolean>();
  for (const id of enemies)
    state.set(
      id,
      !(toggles.find((t) => t.targetId === id)?.targetable ?? false),
    );
  const spans: [number, number][] = [];
  let downSince = [...state.values()].some(Boolean) ? undefined : startMs;
  for (const t of toggles) {
    if (!wanted.has(t.targetId)) continue;
    state.set(t.targetId, t.targetable);
    const at = Math.min(Math.max(t.timeMs, startMs), endMs);
    const down = ![...state.values()].some(Boolean);
    if (down && downSince === undefined) downSince = at;
    else if (!down && downSince !== undefined) {
      if (at > downSince) spans.push([downSince, at]);
      downSince = undefined;
    }
  }
  if (downSince !== undefined && endMs > downSince)
    spans.push([downSince, endMs]);
  return Object.freeze(spans.map((s) => Object.freeze(s)));
}
