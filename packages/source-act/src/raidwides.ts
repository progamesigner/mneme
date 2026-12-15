import { creditOf, hex8, isPlayer } from "./actors";
import type { Encounter } from "./encounters";
import { MITIGATION_STATUSES } from "./mitigation-data";
import { windowLists } from "./windowed";

// t: damage taken reduced and s: barrier, both on a player; d: damage dealt reduced, on an enemy.
export type MitigationKind = "t" | "s" | "d";
const KINDS = new Map<number, { kind: MitigationKind; name: string }>(
  MITIGATION_STATUSES.trim()
    .split("\n")
    .map((line) => {
      const [id, kind, ...name] = line.split(" ");
      return [
        Number.parseInt(id as string, 16),
        { kind: kind as MitigationKind, name: name.join(" ") },
      ];
    }),
);
// Mitigation statuses logged on enemies; the byte reader lets their 26/30 lines through.
export const enemyMitigation: ReadonlySet<number> = new Set(
  [...KINDS].filter(([, v]) => v.kind === "d").map(([id]) => id),
);
// One enemy action must hit at least this many players to be listed.
export const MIN_TARGETS = 3;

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
export type RaidwideWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  hits: readonly RaidwideHit[];
  // Every status the hits name, sorted by id.
  statuses: readonly Mitigation[];
}>;

// One application of a status; a refresh starts a new one, so earlier stamps still see the older one.
type Span = { source: number; start: number; end: number };
// One enemy action line on a player, with the statuses active on the player and on the enemy at its stamp.
type Line = {
  timeMs: number;
  lineNumber: number;
  key: string;
  source: number;
  actionId: number;
  target: number;
  damage: number;
  hp: number | undefined;
  maxHp: number | undefined;
  mitigation: number[];
  enemy: number[];
};

const activeAt = (on: Map<number, Span[]> | undefined, timeMs: number) =>
  [...(on ?? [])]
    .filter(([, spans]) =>
      spans.some((a) => timeMs >= a.start && timeMs < a.end),
    )
    .map(([id]) => id)
    .sort((a, b) => a - b);
// Spans that ended this long before a new one are dropped (casts span seconds, not minutes).
const KEEP_MS = 60_000;

// Groups enemy action lines on players by source, action and sequence (one cast's lines share it). Each line must be
// stamped in the window's range; of the lines kept, the first gives the hit's stamp and the enemy's statuses, and each
// target's first gives its HP and statuses (at that line's stamp); damage sums over them. A status counts from its 26
// to its duration's end or a 30 from the same source; enemy-side ones only when a player applied them.
export function raidwideTracker() {
  const onActor = new Map<number, Map<number, Span[]>>();
  const names = new Map<number, string>();
  // Action name per group key, read from the group's first line.
  const actionNames = new Map<string, string>();
  const lists = windowLists<Line>();
  return {
    add(
      time: number,
      source: number,
      target: number,
      effectId: number,
      duration: number | undefined,
      name: string,
    ) {
      const data = KINDS.get(effectId);
      if (data === undefined) return;
      if (
        data.kind === "d"
          ? isPlayer(target) || !isPlayer(source)
          : !isPlayer(target)
      )
        return;
      if (name) names.set(effectId, name);
      let on = onActor.get(target);
      if (on === undefined) {
        on = new Map();
        onActor.set(target, on);
      }
      const spans = (on.get(effectId) ?? []).filter(
        (a) => a.end > time - KEEP_MS,
      );
      const last = spans.at(-1);
      if (last) last.end = Math.min(last.end, time);
      spans.push({
        source,
        start: time,
        end:
          duration === undefined
            ? Number.POSITIVE_INFINITY
            : time + Math.round(duration * 1000),
      });
      on.set(effectId, spans);
    },
    remove(time: number, source: number, target: number, effectId: number) {
      const last = onActor.get(target)?.get(effectId)?.at(-1);
      if (last && last.source === source) last.end = Math.min(last.end, time);
    },
    // A 21/22 line with at least one damage effect; damage sums its figures.
    hit(
      windowId: number | undefined,
      timeMs: number,
      lineNumber: number,
      source: number,
      owner: number,
      target: number,
      actionId: number,
      actionName: () => string,
      sequence: number,
      damage: number,
      hp: number | undefined,
      maxHp: number | undefined,
    ) {
      if (windowId === undefined || !isPlayer(target)) return;
      if (creditOf(source, owner) !== 0) return;
      // A line without a readable sequence (-1) stands alone.
      const key = `${windowId}:${source}:${actionId}:${sequence < 0 ? `L${lineNumber}` : sequence}`;
      if (!actionNames.has(key)) actionNames.set(key, actionName());
      lists.push(windowId, {
        timeMs,
        lineNumber,
        key,
        source,
        actionId,
        target,
        damage,
        hp,
        maxHp,
        mitigation: activeAt(onActor.get(target), timeMs),
        enemy: activeAt(onActor.get(source), timeMs),
      });
    },
    close(encounter: Encounter): RaidwideWindow | undefined {
      const taken = lists.take(encounter);
      const groupNames = new Map(actionNames);
      for (const key of actionNames.keys())
        if (key.startsWith(`${encounter.start.lineNumber}:`))
          actionNames.delete(key);
      if (taken === undefined) return undefined;
      // Lines in range (take filters each), grouped in order of their first kept line.
      const groups = new Map<
        string,
        { first: Line; targets: Map<number, Line> }
      >();
      for (const line of taken.items) {
        let g = groups.get(line.key);
        if (g === undefined) {
          g = { first: line, targets: new Map() };
          groups.set(line.key, g);
        }
        const known = g.targets.get(line.target);
        if (known)
          g.targets.set(line.target, {
            ...known,
            damage: known.damage + line.damage,
          });
        else g.targets.set(line.target, line);
      }
      const ids = new Set<number>();
      const hits = [...groups.values()]
        .filter((g) => g.targets.size >= MIN_TARGETS)
        .map(({ first: g, targets }): RaidwideHit => {
          for (const id of g.enemy) ids.add(id);
          return Object.freeze({
            timeMs: g.timeMs,
            lineNumber: g.lineNumber,
            sourceId: hex8(g.source),
            actionId: g.actionId,
            actionName: groupNames.get(g.key) ?? "",
            targets: Object.freeze(
              [...targets]
                .sort((a, b) => a[0] - b[0])
                .map(([id, t]) => {
                  for (const m of t.mitigation) ids.add(m);
                  return Object.freeze({
                    actor: hex8(id),
                    damage: t.damage,
                    hp: t.hp,
                    maxHp: t.maxHp,
                    mitigation: Object.freeze(t.mitigation),
                  });
                }),
            ),
            enemy: Object.freeze(g.enemy),
          });
        });
      return Object.freeze({
        windowId: taken.windowId,
        startMs: taken.startMs,
        endMs: taken.endMs,
        hits: Object.freeze(hits),
        statuses: Object.freeze(
          [...ids]
            .sort((a, b) => a - b)
            .map((id) => {
              const data = KINDS.get(id) as {
                kind: MitigationKind;
                name: string;
              };
              return Object.freeze({
                id,
                kind: data.kind,
                name: names.get(id) ?? data.name,
              });
            }),
        ),
      });
    },
  };
}
