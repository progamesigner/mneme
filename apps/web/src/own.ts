import { once } from "./memo";
import type { EffectUptime, SkillRow } from "./report";
import type { Span } from "./spans";

// A player's own casts and statuses, indexed once per row and shared by every check.

// One cast; its fields are SkillRow's per-cast lists at the same place. enemies: distinct non-player targets.
export type Cast = Readonly<{
  id: number;
  at: number;
  start: number;
  castMs: number;
  gcd: boolean;
  hit: boolean;
  combo: boolean;
  mp: number | undefined;
  enemies: readonly string[];
}>;

const NONE: readonly never[] = [];

const castsOfRow = (s: SkillRow): Cast[] =>
  s.times.map((at, i) => ({
    id: s.actionId,
    at,
    start: s.starts?.[i] ?? at,
    castMs: s.castMs?.[i] ?? 0,
    gcd: s.kind === "gcd",
    hit: s.hit?.[i] === true,
    combo: s.combo?.[i] === true,
    mp: s.mp?.[i],
    enemies: s.enemies?.[i] ?? NONE,
  }));
const inOrder = (casts: Cast[]) => casts.sort((a, b) => a.at - b.at);

const indexed = once((skills: readonly SkillRow[]) => ({
  own: inOrder(skills.filter((s) => !s.pet).flatMap(castsOfRow)),
  pets: inOrder(skills.filter((s) => s.pet).flatMap(castsOfRow)),
}));

// The player's casts in time order (casts of one ms in the order of the skill rows), or a pet's.
export const ownCasts = (skills: readonly SkillRow[]): readonly Cast[] =>
  indexed(skills).own;
export const petCasts = (skills: readonly SkillRow[]): readonly Cast[] =>
  indexed(skills).pets;

const byStatus = once((effects: readonly EffectUptime[]) => {
  const out = new Map<number, readonly Span[]>();
  for (const e of effects)
    out.set(e.effectId, [...(out.get(e.effectId) ?? NONE), ...e.spans]);
  return out;
});

// When the player had a status, in time order.
export const spansOf = (
  effects: readonly EffectUptime[],
  status: number,
): readonly Span[] => byStatus(effects).get(status) ?? NONE;

// The part of a status's spans the player gave themselves; a report from before it was kept has all of them.
export const ownPart = (e: EffectUptime | undefined): readonly Span[] =>
  e?.own ?? e?.spans ?? NONE;
export const ownSpansOf = (
  effects: readonly EffectUptime[],
  status: number,
): readonly Span[] => ownPart(effects.find((e) => e.effectId === status));
