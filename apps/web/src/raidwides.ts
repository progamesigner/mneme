import {
  MIN_TARGETS,
  type MitigationKind,
  type RaidwideWindow,
} from "@review/source-act";

// An enemy action counts as raidwide when it hits at least this share of the window's members.
export const RAIDWIDE_SHARE = 0.75;

export type RaidwideCoverage = Readonly<{
  id: number;
  name: string;
  kind: MitigationKind;
  // Members hit that had it; for a debuff on the enemy (kind d), every member hit.
  count: number;
}>;
export type RaidwideTarget = Readonly<{
  // Actor id in the actor report, member number in the report.
  player: number;
  damage: number;
  // Share of max HP left after the hit (HP before minus damage); undefined when the line has no HP.
  left: number | undefined;
  // Ids of the mitigation statuses on them at the hit (kinds t and s), as in coverage.
  mitigation: readonly number[];
}>;
export type RaidwideReport = Readonly<{
  offsetMs: number;
  actionId: number;
  action: string;
  // Members hit, and their summed damage.
  hit: number;
  damage: number;
  // Lowest share of max HP left after the hit (HP before minus damage), among members with logged HP.
  lowest: number | undefined;
  // Enemy debuffs first, then statuses by members covered.
  coverage: readonly RaidwideCoverage[];
  // No mitigation or barrier covered at least half the members hit.
  unmitigated: boolean;
  // Each member hit, by player; missing in reports saved or shared by analysis version 2 and older.
  targets?: readonly RaidwideTarget[];
}>;

// Raidwide hits of a window: enemy actions that hit at least RAIDWIDE_SHARE of members (player ids), counting members only.
export function raidwidesOf(
  window: RaidwideWindow | undefined,
  startMs: number,
  members: ReadonlySet<number>,
): readonly RaidwideReport[] {
  if (window === undefined || members.size === 0) return Object.freeze([]);
  const need = Math.max(MIN_TARGETS, Math.ceil(members.size * RAIDWIDE_SHARE));
  const byId = new Map(window.statuses.map((s) => [s.id, s]));
  const out: RaidwideReport[] = [];
  for (const h of window.hits) {
    const targets = h.targets.filter((t) =>
      members.has(Number.parseInt(t.actor, 16)),
    );
    if (targets.length < need) continue;
    const counts = new Map<number, number>();
    for (const id of h.enemy) counts.set(id, targets.length);
    for (const t of targets)
      for (const id of t.mitigation) counts.set(id, (counts.get(id) ?? 0) + 1);
    const coverage = [...counts]
      .flatMap(([id, count]) => {
        const s = byId.get(id);
        return s
          ? [Object.freeze({ id, name: s.name, kind: s.kind, count })]
          : [];
      })
      .sort(
        (a, b) =>
          Number(b.kind === "d") - Number(a.kind === "d") ||
          b.count - a.count ||
          a.id - b.id,
      );
    const each = targets.map((t) =>
      Object.freeze({
        player: Number.parseInt(t.actor, 16),
        damage: t.damage,
        left:
          t.hp !== undefined && t.maxHp
            ? Math.max(0, t.hp - t.damage) / t.maxHp
            : undefined,
        mitigation: Object.freeze([...t.mitigation]),
      }),
    );
    const left = each.flatMap((t) => (t.left === undefined ? [] : [t.left]));
    out.push(
      Object.freeze({
        offsetMs: h.timeMs - startMs,
        actionId: h.actionId,
        action: h.actionName,
        hit: targets.length,
        damage: targets.reduce((sum, t) => sum + t.damage, 0),
        lowest: left.length ? Math.min(...left) : undefined,
        coverage: Object.freeze(coverage),
        unmitigated: !coverage.some((c) => c.count * 2 >= targets.length),
        targets: Object.freeze(each),
      }),
    );
  }
  return Object.freeze(out);
}
