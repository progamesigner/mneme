import {
  MIN_TARGETS,
  type MitigationKind,
  type RaidwideWindow,
} from "@review/source-act";

// An enemy action counts as raidwide when it hits at least this share of the window's members.
export const RAIDWIDE_SHARE = 0.75;
// A raidwide is a wipe attack when over half the members with max HP logged took at least this many times it.
export const WIPE_MULTIPLE = 5;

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
  // A wipe attack (WIPE_MULTIPLE); missing on other hits and in reports by analysis version 3 and older.
  wipe?: true;
}>;

// Wipe attacks kill whatever the party does, so mitigation counts and damage taken leave them out.
export const isWipe = (r: Pick<RaidwideReport, "wipe">) => r.wipe === true;
export const wipeAttacks = <T extends Pick<RaidwideReport, "wipe">>(
  raidwides: readonly T[],
) => raidwides.filter(isWipe);
export const countedRaidwides = <T extends Pick<RaidwideReport, "wipe">>(
  raidwides: readonly T[],
) => raidwides.filter((r) => !isWipe(r));
// The wipe attack behind one member's hit (a death's recap line): same action, same moment, and it hit them.
export const wipeAttackAt = (
  raidwides: readonly RaidwideReport[],
  player: number,
  offsetMs: number,
  actionId: number,
) =>
  wipeAttacks(raidwides).find(
    (r) =>
      r.actionId === actionId &&
      Math.abs(r.offsetMs - offsetMs) <= WIPE_HIT_SLACK_MS &&
      r.targets?.some((t) => t.player === player),
  );
// A raidwide's time is its first line's; the lines of one hit can be logged a little apart.
const WIPE_HIT_SLACK_MS = 100;
// What a member took from wipe attacks, to take off their logged total.
export const wipeTaken = (
  raidwides: readonly Pick<RaidwideReport, "wipe" | "targets">[],
  player: number,
) =>
  wipeAttacks(raidwides).reduce(
    (sum, r) =>
      sum + (r.targets?.find((t) => t.player === player)?.damage ?? 0),
    0,
  );

// No mitigation or barrier covered at least half the members hit.
export const unmitigated = (
  coverage: readonly Pick<RaidwideCoverage, "count">[],
  hit: number,
) => !coverage.some((c) => c.count * 2 >= hit);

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
    const sized = targets.filter((t) => t.maxHp);
    const huge = sized.filter(
      (t) => t.damage >= WIPE_MULTIPLE * (t.maxHp ?? 0),
    );
    out.push(
      Object.freeze({
        offsetMs: h.timeMs - startMs,
        actionId: h.actionId,
        action: h.actionName,
        hit: targets.length,
        damage: targets.reduce((sum, t) => sum + t.damage, 0),
        lowest: left.length ? Math.min(...left) : undefined,
        coverage: Object.freeze(coverage),
        unmitigated: unmitigated(coverage, targets.length),
        targets: Object.freeze(each),
        ...(huge.length * 2 > sized.length ? { wipe: true as const } : {}),
      }),
    );
  }
  return Object.freeze(out);
}
