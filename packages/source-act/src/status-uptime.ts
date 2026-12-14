import { type Encounter, type Mark, scanEncounters } from "./encounters";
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
  // When the player had it, as merged [fromMs, toMs) spans in time order (touching spans merge).
  spans: readonly (readonly [number, number])[];
}>;
// One player's uptime of any effect in a group (union across the group's effect ids).
export type GroupUptimeRow = Readonly<{
  target: string;
  group: string;
  uptimeMs: number;
  share: number;
}>;
export type UptimeWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // Sorted by player id, then effect id.
  rows: readonly UptimeRow[];
  // Sorted by player id, then group; only groups the player had.
  groups: readonly GroupUptimeRow[];
  // Per group any player had, sorted by group: when at least one player had one of its effects, as merged
  // [fromMs, toMs) spans in time order (touching spans merge).
  bands: readonly GroupBand[];
}>;
export type GroupBand = Readonly<{
  group: string;
  spans: readonly (readonly [number, number])[];
}>;

const hex8 = (id: number) => id.toString(16).toUpperCase().padStart(8, "0");
// LogGuide "Object ID": player ids start with byte 10.
const isPlayer = (id: number) => Math.floor(id / 0x1000000) === 0x10;

type Segment = { target: number; effectId: number; start: number; end: number };

// Total length of the union of [from, to) intervals; sorts list.
function unionMs(list: [number, number][]) {
  list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let total = 0;
  let [from, to] = list[0] as [number, number];
  for (const [s, e] of list.slice(1)) {
    if (s > to) {
      total += to - from;
      [from, to] = [s, e];
    } else to = Math.max(to, e);
  }
  return total + to - from;
}

// The union of [from, to) intervals as sorted, merged spans; sorts list.
function unionSpans(list: [number, number][]) {
  list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const spans: [number, number][] = [];
  for (const [s, e] of list) {
    const last = spans[spans.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else spans.push([s, e]);
  }
  return spans;
}

// The uptime state machine shared by statusUptime and summarizeLog. Ids are numbers (hex of 1-8 digits).
// window is the start of the window open at the line, as scanEncounters reports it.
// groups maps effect ids to a group name; each group also gets one merged row per player.
export function uptimeTracker(groups: ReadonlyMap<number, string> = new Map()) {
  // source -> (effect, player) -> segment; numbers make cheaper keys than strings.
  const open = new Map<number, Map<number | string, Segment>>();
  // (effect, player) -> name on the latest 26.
  const names = new Map<number | string, string>();
  const closed = new Map<number, Segment[]>();
  // Player ids differ only in their low 24 bits; ids past 2^29 do not fit a safe integer, so they use a string.
  const pair = (effectId: number, target: number) =>
    effectId < 0x20000000
      ? effectId * 0x1000000 + (target % 0x1000000)
      : `${effectId}|${target}`;
  const bySource = (source: number) => {
    let map = open.get(source);
    if (map === undefined) {
      map = new Map();
      open.set(source, map);
    }
    return map;
  };

  const end = (
    map: Map<number | string, Segment>,
    key: number | string,
    at: number,
    window: Mark | undefined,
  ) => {
    const segment = map.get(key);
    if (segment === undefined) return;
    map.delete(key);
    if (window === undefined || at <= segment.start) return;
    const list = closed.get(window.lineNumber) ?? [];
    list.push({ ...segment, end: at });
    closed.set(window.lineNumber, list);
  };

  return {
    // A 26 line; duration in seconds, undefined when the line has none.
    add(
      time: number,
      source: number,
      target: number,
      effectId: number,
      duration: number | undefined,
      name: string,
      window: Mark | undefined,
    ) {
      if (!isPlayer(target)) return;
      const key = pair(effectId, target);
      names.set(key, name);
      const expiry =
        duration === undefined
          ? Number.POSITIVE_INFINITY
          : time + Math.round(duration * 1000);
      const map = bySource(source);
      const segment = map.get(key);
      if (segment && time > segment.end) end(map, key, segment.end, window);
      const current = map.get(key);
      if (current) current.end = expiry;
      else map.set(key, { target, effectId, start: time, end: expiry });
    },
    // A 30 line.
    remove(
      time: number,
      source: number,
      target: number,
      effectId: number,
      window: Mark | undefined,
    ) {
      if (!isPlayer(target)) return;
      const map = open.get(source);
      const key = pair(effectId, target);
      const segment = map?.get(key);
      if (map && segment) end(map, key, Math.min(time, segment.end), window);
    },
    // The window's uptime when it closes; undefined for windows that are skipped.
    close(encounter: Encounter): UptimeWindow | undefined {
      const { start, end: stop } = encounter;
      const segments = closed.get(start.lineNumber) ?? [];
      closed.delete(start.lineNumber);
      const startMs = timestampMs(start.timestamp);
      const endMs = stop && timestampMs(stop.timestamp);
      if (startMs === undefined || endMs === undefined || endMs <= startMs)
        return undefined;
      type Part = {
        target: number;
        effectId: number;
        list: [number, number][];
      };
      const parts = new Map<number | string, Part>();
      const clip = (s: Segment) => {
        const from = Math.max(s.start, startMs);
        const to = Math.min(s.end, endMs);
        if (to <= from) return;
        const key = pair(s.effectId, s.target);
        const part = parts.get(key);
        if (part) part.list.push([from, to]);
        else
          parts.set(key, {
            target: s.target,
            effectId: s.effectId,
            list: [[from, to]],
          });
      };
      for (const s of segments) clip(s);
      for (const map of open.values()) for (const s of map.values()) clip(s);
      const grouped = new Map<
        string,
        { target: number; group: string; list: [number, number][] }
      >();
      for (const { target, effectId, list } of parts.values()) {
        const group = groups.get(effectId);
        if (group === undefined) continue;
        const key = `${target}|${group}`;
        const entry = grouped.get(key);
        if (entry) entry.list.push(...list);
        else grouped.set(key, { target, group, list: [...list] });
      }
      const rows: (UptimeRow & { id: number })[] = [];
      for (const [key, { target, effectId, list }] of parts) {
        const spans = unionSpans([...list]);
        const total = spans.reduce((sum, [from, to]) => sum + to - from, 0);
        rows.push({
          id: target,
          target: hex8(target),
          effectId,
          effectName: names.get(key) ?? "",
          uptimeMs: total,
          share: total / (endMs - startMs),
          spans: Object.freeze(spans.map((span) => Object.freeze(span))),
        });
      }
      rows.sort((a, b) => a.id - b.id || a.effectId - b.effectId);
      const merged = [...grouped.values()].map(({ target, group, list }) => {
        const total = unionMs(list);
        return {
          target,
          group,
          uptimeMs: total,
          share: total / (endMs - startMs),
        };
      });
      merged.sort(
        (a, b) =>
          a.target - b.target ||
          (a.group < b.group ? -1 : a.group > b.group ? 1 : 0),
      );
      const bandLists = new Map<string, [number, number][]>();
      for (const { group, list } of grouped.values()) {
        const all = bandLists.get(group);
        if (all) all.push(...list);
        else bandLists.set(group, [...list]);
      }
      const bands = [...bandLists]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([group, list]) =>
          Object.freeze({
            group,
            spans: Object.freeze(
              unionSpans(list).map((span) => Object.freeze(span)),
            ),
          }),
        );
      return Object.freeze({
        windowId: start.lineNumber,
        startMs,
        endMs,
        rows: Object.freeze(
          rows.map(({ id: _, ...row }) => Object.freeze(row)),
        ),
        groups: Object.freeze(
          merged.map(({ target, ...row }) =>
            Object.freeze({ target: hex8(target), ...row }),
          ),
        ),
        bands: Object.freeze(bands),
      });
    },
  };
}

// Status uptime of players per closed window. Segments are kept per (source, player, effect): a 26 opens one and sets
// its expiry to the time plus the rounded duration in ms (none when duration is undefined); a later 26 moves the
// expiry, or ends the segment at a passed expiry and opens a new one; a 30 ends it at min(time, expiry).
// A window counts segments that end on a line inside it or are open at its end line (those end at their expiry),
// clipped to [startMs, endMs] and merged per (player, effect) across sources. Windows that are unterminated or
// whose end is not after their start are skipped. A group's row merges its effects' clipped parts per player
// across sources and effect ids. Rules and sources are in docs/architecture.md.
export function* statusUptime(
  items: Iterable<ActEventItem>,
  groups: ReadonlyMap<number, string> = new Map(),
): Generator<UptimeWindow, void, undefined> {
  const tracker = uptimeTracker(groups);
  for (const item of scanEncounters(
    items,
    (e) => e.type === "status-add" || e.type === "status-remove",
  )) {
    if (item.type === "pass") {
      const event = item.event as StatusChange;
      const time = timestampMs(event.timestamp);
      if (time === undefined) continue;
      const source = Number.parseInt(event.sourceId, 16);
      const target = Number.parseInt(event.targetId, 16);
      if (event.type === "status-add")
        tracker.add(
          time,
          source,
          target,
          event.effectId,
          event.duration,
          event.effectName,
          item.window,
        );
      else tracker.remove(time, source, target, event.effectId, item.window);
    } else if (item.type === "encounter") {
      const window = tracker.close(item.encounter);
      if (window) yield window;
    }
  }
}
