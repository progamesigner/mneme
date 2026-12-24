import { hex8, isPlayer } from "./actors";
import { expiryOf } from "./readings";
import { type ClosedRange, entry, type Tracker } from "./windowed";

type Span = readonly [number, number];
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
  spans: readonly Span[];
  // The same for what the player gave itself: each from its start until it ran out or the effect left the player, so
  // the same buff from another player that replaces it does not cut it short.
  own: readonly Span[];
}>;
// One player's uptime of any effect in a group (union across the group's effect ids).
export type GroupUptimeRow = Readonly<{
  target: string;
  group: string;
  uptimeMs: number;
  share: number;
}>;
export type GroupBand = Readonly<{ group: string; spans: readonly Span[] }>;
export type UptimeWindow = ClosedRange &
  Readonly<{
    // Sorted by player id, then effect id.
    rows: readonly UptimeRow[];
    // Sorted by player id, then group; only groups the player had.
    groups: readonly GroupUptimeRow[];
    // Per group any player had, sorted by group: when at least one player had one of its effects, as merged spans.
    bands: readonly GroupBand[];
  }>;

// The union of [from, to) spans as sorted, merged spans.
function union(spans: readonly Span[]): Span[] {
  const merged: [number, number][] = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}
const byKey = <T>([a]: readonly [string, T], [b]: readonly [string, T]) =>
  a < b ? -1 : 1;

// One effect on one player: what runs now, per source, and what ended in the open window.
type Tracked = {
  name: string;
  running: Map<number, { start: number; end: number }>;
  ended: Span[];
  // The player's own ones that ended in the open window, with the time they would have run out.
  ownEnded: Span[];
};

// groups maps effect ids to a group name; each group also gets one merged row per player.
export function uptimeTracker(
  groups: ReadonlyMap<number, string>,
): Tracker<UptimeWindow> {
  const players = new Map<number, Map<number, Tracked>>();
  return {
    status(line, open) {
      const { add, timeMs, source, target, effectId } = line;
      if (!isPlayer(target)) return;
      const effects = entry(players, target, () => new Map());
      const tracked: Tracked = entry(effects, effectId, () => ({
        name: "",
        running: new Map(),
        ended: [],
        ownEnded: [],
      }));
      const { running, ended, ownEnded } = tracked;
      const now = running.get(source);
      // A 30 line ends the status at once, a 26 after its time ran out at that time; else a 26 extends it.
      const over = now && (!add || timeMs > now.end);
      if (over) {
        if (open) {
          ended.push([now.start, Math.min(timeMs, now.end)]);
          if (source === target) ownEnded.push([now.start, now.end]);
        }
        running.delete(source);
      }
      if (!add) return;
      tracked.name = line.name();
      if (now && !over) now.end = expiryOf(line);
      else running.set(source, { start: timeMs, end: expiryOf(line) });
    },
    close(range) {
      const { startMs = 0, endMs = 0 } = range ?? {};
      const rows: UptimeRow[] = [];
      const shareOf = (target: string, spans: readonly Span[]) => {
        const uptimeMs = spans.reduce((sum, [from, to]) => sum + to - from, 0);
        return { target, uptimeMs, share: uptimeMs / (endMs - startMs) };
      };
      const grouped: GroupUptimeRow[] = [];
      const bands = new Map<string, Span[]>();
      for (const [player, effects] of [...players].sort(
        (a, b) => a[0] - b[0],
      )) {
        const target = hex8(player);
        const byGroup = new Map<string, Span[]>();
        for (const [effectId, tracked] of [...effects].sort(
          (a, b) => a[0] - b[0],
        )) {
          const { name, running, ended } = tracked;
          const spans = union(
            [
              ...ended,
              ...[...running.values()].map((s) => [s.start, s.end] as const),
            ]
              .map(
                ([from, to]) =>
                  [Math.max(from, startMs), Math.min(to, endMs)] as const,
              )
              .filter(([from, to]) => to > from),
          );
          const mine = running.get(player);
          const own = union(
            [
              ...tracked.ownEnded,
              ...(mine ? [[mine.start, mine.end] as const] : []),
            ].flatMap(([start, end]) => {
              const from = Math.max(start, startMs);
              const held = spans.find(([a, b]) => a <= from && from < b);
              return held && from < end
                ? [[from, Math.min(end, held[1])] as const]
                : [];
            }),
          );
          tracked.ended = [];
          tracked.ownEnded = [];
          // What ran out before this window cannot reach a later one.
          for (const [source, s] of running)
            if (s.end <= startMs) running.delete(source);
          if (running.size === 0) effects.delete(effectId);
          if (spans.length === 0) continue;
          const { uptimeMs, share } = shareOf(target, spans);
          rows.push({
            target,
            effectId,
            effectName: name,
            uptimeMs,
            share,
            spans,
            own,
          });
          const group = groups.get(effectId);
          if (group !== undefined)
            entry(byGroup, group, () => []).push(...spans);
        }
        if (effects.size === 0) players.delete(player);
        for (const [group, spans] of [...byGroup].sort(byKey)) {
          const { uptimeMs, share } = shareOf(target, union(spans));
          grouped.push({ target, group, uptimeMs, share });
          entry(bands, group, () => []).push(...spans);
        }
      }
      return (
        range && {
          ...range,
          rows,
          groups: grouped,
          bands: [...bands]
            .sort(byKey)
            .map(([group, spans]) => ({ group, spans: union(spans) })),
        }
      );
    },
  };
}
