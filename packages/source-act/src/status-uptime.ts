import { type Mark, scanEncounters } from "./encounters";
import type { ActEventItem, StatusChange } from "./events";
import { timestampMs } from "./time";

export type UptimeRow = Readonly<{
  // Player id as 8 uppercase hex digits.
  target: string;
  effectId: number;
  // Name on the latest 26 line for this player and effect.
  effectName: string;
  uptimeMs: number;
  // uptimeMs / (endMs - startMs).
  share: number;
}>;
export type UptimeWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // Sorted by player id, then effect id.
  rows: readonly UptimeRow[];
}>;

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

type Segment = { target: string; effectId: number; start: number; end: number };

// Status uptime of players per closed window. Segments are kept per (source, player, effect): a 26 opens one and sets
// its expiry to the time plus the rounded duration in ms (none when duration is undefined); a later 26 moves the
// expiry, or ends the segment at a passed expiry and opens a new one; a 30 ends it at min(time, expiry).
// A window counts segments that end on a line inside it or are open at its end line (those end at their expiry),
// clipped to [startMs, endMs] and merged per (player, effect) across sources. Windows that are unterminated or
// whose end is not after their start are skipped. Rules and sources are in docs/architecture.md.
export function* statusUptime(
  items: Iterable<ActEventItem>,
): Generator<UptimeWindow, void, undefined> {
  const open = new Map<string, Segment>();
  const names = new Map<string, string>();
  const closed = new Map<number, Segment[]>();

  const end = (key: string, at: number, window: Mark | undefined) => {
    const segment = open.get(key);
    if (segment === undefined) return;
    open.delete(key);
    if (window === undefined || at <= segment.start) return;
    const list = closed.get(window.lineNumber) ?? [];
    list.push({ ...segment, end: at });
    closed.set(window.lineNumber, list);
  };

  const change = (event: StatusChange, window: Mark | undefined) => {
    const target = normalize(event.targetId);
    if (!target.startsWith("10")) return;
    const time = timestampMs(event.timestamp);
    if (time === undefined) return;
    const key = `${normalize(event.sourceId)}|${target}|${event.effectId}`;
    const segment = open.get(key);
    if (event.type === "status-remove") {
      if (segment) end(key, Math.min(time, segment.end), window);
      return;
    }
    names.set(`${target}|${event.effectId}`, event.effectName);
    const expiry =
      event.duration === undefined
        ? Number.POSITIVE_INFINITY
        : time + Math.round(event.duration * 1000);
    if (segment && time > segment.end) end(key, segment.end, window);
    const current = open.get(key);
    if (current) current.end = expiry;
    else
      open.set(key, {
        target,
        effectId: event.effectId,
        start: time,
        end: expiry,
      });
  };

  for (const item of scanEncounters(
    items,
    (e) => e.type === "status-add" || e.type === "status-remove",
  )) {
    if (item.type === "pass") {
      change(item.event as StatusChange, item.window);
      continue;
    }
    if (item.type !== "encounter") continue;
    const { start, end: stop } = item.encounter;
    const segments = closed.get(start.lineNumber) ?? [];
    closed.delete(start.lineNumber);
    const startMs = timestampMs(start.timestamp);
    const endMs = stop && timestampMs(stop.timestamp);
    if (startMs === undefined || endMs === undefined || endMs <= startMs)
      continue;
    const parts = new Map<string, [number, number][]>();
    for (const s of [...segments, ...open.values()]) {
      const from = Math.max(s.start, startMs);
      const to = Math.min(s.end, endMs);
      if (to <= from) continue;
      const key = `${s.target}|${s.effectId}`;
      const list = parts.get(key) ?? [];
      list.push([from, to]);
      parts.set(key, list);
    }
    const rows: UptimeRow[] = [];
    for (const [key, list] of parts) {
      list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let total = 0;
      let [from, to] = list[0] as [number, number];
      for (const [s, e] of list.slice(1)) {
        if (s > to) {
          total += to - from;
          [from, to] = [s, e];
        } else to = Math.max(to, e);
      }
      total += to - from;
      const [target, effect] = key.split("|") as [string, string];
      rows.push(
        Object.freeze({
          target,
          effectId: Number(effect),
          effectName: names.get(key) ?? "",
          uptimeMs: total,
          share: total / (endMs - startMs),
        }),
      );
    }
    rows.sort(
      (a, b) =>
        Number.parseInt(a.target, 16) - Number.parseInt(b.target, 16) ||
        a.effectId - b.effectId,
    );
    yield Object.freeze({
      windowId: start.lineNumber,
      startMs,
      endMs,
      rows: Object.freeze(rows),
    });
  }
}
