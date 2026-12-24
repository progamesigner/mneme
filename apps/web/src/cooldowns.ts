import { actionInfo, deepFreeze, recastReductions } from "@review/source-act";
import { DEFENSIVE_NAMES, DEFENSIVE_ROWS } from "./defensive-data";
import { learned } from "./level";
import { groupBy } from "./lists";
import { ownCasts } from "./own";
import type { Patch } from "./patch";
import type { SkillRow, WindowReport } from "./report";
import { lengthOf, mergeSpans, outside, type Span } from "./spans";

export { mergeSpans, outside };

// Only cooldowns at least this long are checked; shorter ones are spent as they come.
export const MIN_COOLDOWN_MS = 20000;

// A charge due this soon after a use counts as back: log stamps jitter by tens of milliseconds.
export const READY_TOLERANCE_MS = 500;

export type CooldownUse = Readonly<{
  // The first action of a shared group (lowest id); actionIds lists all, names as logged in the same order.
  actionId: number;
  actionIds: readonly number[];
  names: readonly string[];
  // Recast and charges are level-cap values (xivanalysis), not XIVAPI base ones.
  levelCap: boolean;
  recastMs: number;
  charges: number;
  uses: number;
  // All charges at the window start, then one charge per recast: charges + floor(duration / recast).
  possible: number;
  // Time spent with every charge ready (the cooldown not running), outside the player's dead spans.
  heldMs: number;
  // Each held stretch outside dead spans, from the window start; the last one can run to the end.
  held: readonly Span[];
  // Uses with no charge left in the model: a cooldown reduction or data the table does not know.
  early: number;
  dealsDamage: boolean;
}>;

// Spans from each death of the player to its next revive (or the window end), from the window start.
export function deadSpans(
  window: Pick<WindowReport, "deaths" | "revives" | "durationMs">,
  player: number,
): readonly Span[] {
  const end = window.durationMs ?? 0;
  return mergeSpans(
    window.deaths
      .filter((d) => d.player === player && d.offsetMs < end)
      .map(({ offsetMs }) => {
        const back = window.revives.find(
          (r) => r.player === player && r.offsetMs >= offsetMs,
        );
        return [offsetMs, Math.min(back?.offsetMs ?? end, end)] as const;
      }),
  );
}

// Charge model per own action, or per shared group, with a recast of at least MIN_COOLDOWN_MS: full at the start,
// one charge back per recast while not full, each use spends one. Held time is the time at full charges.
// An own cast listed by recastReductions brings the recovering charge closer by its ms; the excess carries over.
export function cooldownUses(
  skills: readonly SkillRow[],
  durationMs: number,
  dead: readonly Span[],
  level?: number,
): readonly CooldownUse[] {
  const groups = groupBy(
    skills.filter(
      (k) => k.kind !== "other" && (k.recastMs ?? 0) >= MIN_COOLDOWN_MS,
    ),
    (k) => k.group ?? `#${k.actionId}`,
  );
  const uses = [...groups.values()].map((group): CooldownUse => {
    const members = group.toSorted((a, b) => a.actionId - b.actionId);
    const [first] = members as [SkillRow];
    const recastMs = first.recastMs ?? 0;
    const max = Math.max(1, first.charges ?? 1);
    const times = members.flatMap((m) => m.times);
    // Uses and the casts that shorten the cooldown (cut: by how much), in time order; at one stamp cuts come first.
    const events = [
      ...recastReductions(first.actionId, level).flatMap(({ actionIds, ms }) =>
        ownCasts(skills)
          .filter((c) => actionIds.includes(c.id))
          .map(({ at }) => ({ at, cut: ms })),
      ),
      ...times.map((at) => ({ at, cut: 0 })),
    ].sort((a, b) => a.at - b.at);
    let charges = max;
    let next = Infinity;
    let fullSince = 0;
    let early = 0;
    const full: Span[] = [];
    // Gives the charges due by a time; one that a cut completes is back at the cut (notBefore), not earlier.
    const advance = (to: number, notBefore = 0) => {
      while (charges < max && next <= to) {
        charges++;
        if (charges === max) fullSince = Math.max(next, notBefore);
        next = charges === max ? Infinity : next + recastMs;
      }
    };
    for (const { at, cut } of events) {
      advance(cut ? at : at + READY_TOLERANCE_MS);
      if (cut) {
        next -= cut;
        advance(at, at);
        continue;
      }
      if (charges === max && at > fullSince) full.push([fullSince, at]);
      if (charges === max || charges === 0) next = at + recastMs;
      if (charges === 0) early++;
      else charges--;
    }
    advance(durationMs);
    if (charges === max && durationMs > fullSince)
      full.push([fullSince, durationMs]);
    const held = full.flatMap(([a, b]) => outside(a, b, dead));
    return {
      actionId: first.actionId,
      actionIds: members.map((m) => m.actionId),
      names: members.map((m) => m.name),
      levelCap: first.levelCap,
      recastMs,
      charges: max,
      uses: times.length,
      possible: max + Math.floor(durationMs / recastMs),
      heldMs: lengthOf(held),
      held,
      early,
      dealsDamage: members.some((m) => m.damage > 0),
    };
  });
  return deepFreeze(
    uses.sort((a, b) => b.heldMs - a.heldMs || a.actionId - b.actionId),
  );
}

// The held cooldowns for the cooldown table, damage first then longest held. Those the defensives
// table lists are left out there, so each skill is in exactly one of the two tables.
export function heldCooldowns(
  cooldowns: readonly CooldownUse[],
  defensives: readonly DefensiveUse[],
): readonly CooldownUse[] {
  const listed = new Set(defensives.map((d) => d.actionId));
  return cooldowns
    .filter((u) => u.heldMs > 0 && !u.actionIds.some((id) => listed.has(id)))
    .sort(
      (a, b) =>
        Number(b.dealsDamage) - Number(a.dealsDamage) || b.heldMs - a.heldMs,
    );
}

const defensiveJobs = new Map(
  DEFENSIVE_ROWS.trim()
    .split("\n")
    .map((line) => {
      const [job = "", ...ids] = line.split(" ");
      return [job, ids.map(Number)] as const;
    }),
);

const defensiveNames = new Map(
  DEFENSIVE_NAMES.trim()
    .split("\n")
    .map((line) => {
      const at = line.indexOf(" ");
      return [Number(line.slice(0, at)), line.slice(at + 1)] as const;
    }),
);

export type DefensiveUse = Readonly<{
  actionId: number;
  // The name as logged when the player used it, else xivanalysis's English name.
  name: string;
  uses: number;
  // Charges + floor(duration / recast) at level cap; undefined without recast data.
  possible: number | undefined;
  recastMs: number | undefined;
  // Offsets of each use from the window start.
  times: readonly number[];
}>;

// The job's defensive actions as xivanalysis tracks them (defensive-data.ts), each with uses and possible uses.
// Actions sharing a cooldown group are listed one by one, so their possible uses overlap.
// What a synced player has in place of a defensive learned later: its action id and English name.
const UPGRADED_FROM: ReadonlyMap<number, readonly [number, string]> = new Map([
  [36920, [17, "Sentinel"]], // Guardian
  [36923, [44, "Vengeance"]], // Damnation
  [25751, [3551, "Raw Intuition"]], // Bloodwhetting
  [36927, [3636, "Shadow Wall"]], // Shadowed Vigil
  [36935, [16148, "Nebula"]], // Great Nebula
  [25758, [16161, "Heart of Stone"]], // Heart of Corundum
  [24302, [24288, "Physis"]], // Physis II
  [36962, [7498, "Third Eye"]], // Tengentsu
]);

export function defensiveUses(
  abbreviation: string,
  skills: readonly SkillRow[],
  durationMs: number,
  level?: number,
  patch?: Patch,
): readonly DefensiveUse[] {
  const known = (defensiveJobs.get(abbreviation) ?? []).flatMap((id) => {
    const at = learned(id, level, patch)
      ? ([id, defensiveNames.get(id)] as const)
      : UPGRADED_FROM.get(id);
    return at && learned(at[0], level, patch) ? [at] : [];
  });
  return known.map(([actionId, english]) => {
    const own = skills.find((k) => !k.pet && k.actionId === actionId);
    const info = actionInfo(actionId, level);
    const recastMs = info?.recastMs;
    return Object.freeze({
      actionId,
      name: own?.name || english || String(actionId),
      uses: own?.casts ?? 0,
      possible:
        recastMs && recastMs > 0
          ? Math.max(1, info?.charges ?? 1) + Math.floor(durationMs / recastMs)
          : undefined,
      recastMs,
      times: own?.times ?? [],
    });
  });
}
