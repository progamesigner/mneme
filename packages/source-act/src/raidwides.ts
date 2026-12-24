import { hex8, isPlayer } from "./actors";
import { MITIGATION_STATUSES } from "./mitigation-data";
import { expiryOf } from "./readings";
import { type ClosedRange, entry, type Tracker, windowList } from "./windowed";

// t: damage taken reduced and s: barrier, both on a player; d: damage dealt reduced, on an enemy.
export type MitigationKind = "t" | "s" | "d";
const KINDS: ReadonlyMap<number, { kind: MitigationKind; name: string }> =
  new Map(
    MITIGATION_STATUSES.trim()
      .split("\n")
      .map((line) => {
        const [id = "", kind, ...name] = line.split(" ");
        return [
          Number.parseInt(id, 16),
          { kind: kind as MitigationKind, name: name.join(" ") },
        ];
      }),
  );
// Mitigation statuses logged on enemies; the byte reader lets their 26/30 lines through.
export const enemyMitigation: ReadonlySet<number> = new Set(
  [...KINDS].flatMap(([id, { kind }]) => (kind === "d" ? [id] : [])),
);
// One enemy action must hit at least this many players to be listed.
export const MIN_TARGETS = 3;
// A status that ended this long before a new one is dropped (casts span seconds, not minutes).
const KEEP_MS = 60_000;

export type Mitigation = Readonly<{
  id: number;
  kind: MitigationKind;
  // The name from the status's latest 26 line, else the English name of the data.
  name: string;
}>;
export type RaidwideTarget = Readonly<{
  actor: string;
  // Sum of the damage figures on this player from the action's lines.
  damage: number;
  // HP before the hit, from the line (undefined when not logged).
  hp: number | undefined;
  maxHp: number | undefined;
  // Mitigation status ids on the player at the stamp of its first kept line, sorted.
  mitigation: readonly number[];
}>;
export type RaidwideHit = Readonly<{
  timeMs: number;
  lineNumber: number;
  sourceId: string;
  actionId: number;
  actionName: string;
  // Sorted by player id.
  targets: readonly RaidwideTarget[];
  // Mitigation status ids on the enemy that acted, at the first kept line's stamp, sorted.
  enemy: readonly number[];
}>;
export type RaidwideWindow = ClosedRange &
  Readonly<{
    hits: readonly RaidwideHit[];
    // Every status the hits name, sorted by id.
    statuses: readonly Mitigation[];
  }>;

// One application of a status; a refresh starts a new one, so earlier stamps still see the older one.
type Span = { source: number; start: number; end: number };
// One enemy action line on a player.
type Line = Omit<RaidwideHit, "targets"> &
  Readonly<{ key: string; target: RaidwideTarget }>;

const byNumber = (a: number, b: number) => a - b;

// Groups enemy action lines on players by source, action and sequence (one cast's lines share it). Of the lines kept,
// the first gives the hit's stamp and the enemy's statuses, and each target's first gives its HP and statuses (at that
// line's stamp); damage sums over them. A status counts from its 26 to its duration's end or a 30 from the same source;
// enemy-side ones only when a player applied them.
export function raidwideTracker(): Tracker<RaidwideWindow> {
  const onActor = new Map<number, Map<number, Span[]>>();
  const names = new Map<number, string>();
  // Action name per group, read from the group's first line.
  const actionNames = new Map<string, string>();
  const lines = windowList<Line>();
  const activeAt = (actor: number, timeMs: number) => {
    const active: number[] = [];
    for (const [id, spans] of onActor.get(actor) ?? [])
      for (const s of spans)
        if (timeMs >= s.start && timeMs < s.end) {
          active.push(id);
          break;
        }
    return active.length > 1 ? active.sort(byNumber) : active;
  };
  return {
    status(line) {
      const { add, timeMs, source, target, effectId } = line;
      const data = KINDS.get(effectId);
      if (data === undefined) return;
      if (!add) {
        const last = onActor.get(target)?.get(effectId)?.at(-1);
        if (last?.source === source) last.end = Math.min(last.end, timeMs);
        return;
      }
      const onEnemy = data.kind === "d";
      if (onEnemy === isPlayer(target) || (onEnemy && !isPlayer(source)))
        return;
      const name = line.name();
      if (name) names.set(effectId, name);
      const on = entry(onActor, target, () => new Map<number, Span[]>());
      const spans = (on.get(effectId) ?? []).filter(
        (s) => s.end > timeMs - KEEP_MS,
      );
      const last = spans.at(-1);
      if (last) last.end = Math.min(last.end, timeMs);
      on.set(effectId, [
        ...spans,
        { source, start: timeMs, end: expiryOf(line) },
      ]);
    },
    hit(hit, open) {
      const { timeMs, lineNumber, source, target, actionId, sequence } = hit;
      if (!open || !hit.damaging || hit.caster !== 0 || !isPlayer(target))
        return;
      // A line without a readable sequence stands alone.
      const key = `${source}:${actionId}:${sequence < 0 ? `L${lineNumber}` : sequence}`;
      lines.push({
        timeMs,
        lineNumber,
        key,
        sourceId: hex8(source),
        actionId,
        actionName: entry(actionNames, key, hit.actionName),
        target: {
          actor: hex8(target),
          damage: hit.damage,
          hp: hit.hp,
          maxHp: hit.maxHp,
          mitigation: activeAt(target, timeMs),
        },
        enemy: activeAt(source, timeMs),
      });
    },
    close(range) {
      const kept = lines.take(range);
      actionNames.clear();
      if (range === undefined || kept === undefined) return undefined;
      const groups = new Map<
        string,
        { first: Line; targets: Map<string, RaidwideTarget> }
      >();
      for (const line of kept) {
        const { targets } = entry(groups, line.key, () => ({
          first: line,
          targets: new Map(),
        }));
        const { target } = line;
        const known = targets.get(target.actor);
        targets.set(
          target.actor,
          known ? { ...known, damage: known.damage + target.damage } : target,
        );
      }
      const hits = [...groups.values()]
        .filter((g) => g.targets.size >= MIN_TARGETS)
        .map(({ first, targets }) => ({
          timeMs: first.timeMs,
          lineNumber: first.lineNumber,
          sourceId: first.sourceId,
          actionId: first.actionId,
          actionName: first.actionName,
          targets: [...targets.values()].sort((a, b) =>
            a.actor < b.actor ? -1 : 1,
          ),
          enemy: first.enemy,
        }));
      const ids = new Set(
        hits.flatMap((h) => [
          ...h.enemy,
          ...h.targets.flatMap((t) => t.mitigation),
        ]),
      );
      const statuses = [...ids].sort(byNumber).flatMap((id) => {
        const data = KINDS.get(id);
        return data
          ? [{ id, kind: data.kind, name: names.get(id) ?? data.name }]
          : [];
      });
      return { ...range, hits, statuses };
    },
  };
}
