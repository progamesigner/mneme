import { actionInfo, recastReductions } from "@review/source-act";
import { DEFENSIVE_NAMES, DEFENSIVE_ROWS } from "./defensive-data";
import { learned } from "./level";
import type { Patch } from "./patch";
import type { SkillRow, WindowReport } from "./report";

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
  held: readonly (readonly [number, number])[];
  // Uses with no charge left in the model: a cooldown reduction or data the table does not know.
  early: number;
  dealsDamage: boolean;
}>;

// Parts of [from, to] outside the given spans (sorted, not overlapping).
export function outside(
  from: number,
  to: number,
  spans: readonly (readonly [number, number])[],
) {
  const out: [number, number][] = [];
  let at = from;
  for (const [a, b] of spans) {
    if (b <= at || a >= to) continue;
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out;
}

// Union of two lists of sorted spans, sorted and merged where they touch.
export function mergeSpans(
  a: readonly (readonly [number, number])[],
  b: readonly (readonly [number, number])[],
): readonly (readonly [number, number])[] {
  const out: [number, number][] = [];
  for (const [from, to] of [...a, ...b].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

// Spans from each death of the player to its next revive (or the window end), from the window start.
export function deadSpans(
  window: Pick<WindowReport, "deaths" | "revives" | "durationMs">,
  player: number,
): readonly (readonly [number, number])[] {
  const end = window.durationMs ?? 0;
  const spans: [number, number][] = [];
  for (const d of window.deaths) {
    if (d.player !== player || d.offsetMs >= end) continue;
    const back = window.revives.find(
      (r) => r.player === player && r.offsetMs >= d.offsetMs,
    )?.offsetMs;
    const last = spans.at(-1);
    const to = Math.min(back ?? end, end);
    if (last && d.offsetMs <= last[1]) last[1] = Math.max(last[1], to);
    else spans.push([d.offsetMs, to]);
  }
  return spans;
}

// Charge model per own action, or per shared group, with a recast of at least MIN_COOLDOWN_MS: full at the start,
// one charge back per recast while not full, each use spends one. Held time is the time at full charges.
// An own cast listed by recastReductions brings the recovering charge closer by its ms; the excess carries over.
export function cooldownUses(
  skills: readonly SkillRow[],
  durationMs: number,
  dead: readonly (readonly [number, number])[],
  level?: number,
): readonly CooldownUse[] {
  const out: CooldownUse[] = [];
  const groups = new Map<string, SkillRow[]>();
  for (const k of skills) {
    if (k.kind === "other" || (k.recastMs ?? 0) < MIN_COOLDOWN_MS) continue;
    const key = k.group ?? `#${k.actionId}`;
    groups.set(key, [...(groups.get(key) ?? []), k]);
  }
  for (const members of groups.values()) {
    members.sort((a, b) => a.actionId - b.actionId);
    const k = members[0] as SkillRow;
    const times = members.flatMap((m) => m.times).sort((a, b) => a - b);
    // [time, ms] of own casts that shorten this cooldown, in time order.
    const cuts = recastReductions(k.actionId, level)
      .flatMap(({ actionIds, ms }) =>
        skills
          .filter((r) => !r.pet && actionIds.includes(r.actionId))
          .flatMap((r) => r.times.map((t) => [t, ms] as const)),
      )
      .sort((a, b) => a[0] - b[0]);
    const recast = k.recastMs ?? 0;
    const max = Math.max(1, k.charges ?? 1);
    let charges = max;
    let next = Number.POSITIVE_INFINITY;
    let fullSince: number | undefined = 0;
    let early = 0;
    const full: [number, number][] = [];
    const advance = (to: number) => {
      while (charges < max && next <= to) {
        charges++;
        if (charges === max) {
          fullSince = next;
          next = Number.POSITIVE_INFINITY;
        } else next += recast;
      }
    };
    let cut = 0;
    // Applies the cuts up to time to; a charge they complete is back at the cut, not earlier.
    const shorten = (to: number) => {
      for (; cut < cuts.length && (cuts[cut]?.[0] ?? 0) <= to; cut++) {
        const [at, ms] = cuts[cut] as readonly [number, number];
        advance(at);
        if (charges === max) continue;
        next -= ms;
        while (charges < max && next <= at) {
          charges++;
          if (charges === max) {
            fullSince = at;
            next = Number.POSITIVE_INFINITY;
          } else next += recast;
        }
      }
    };
    for (const t of times) {
      shorten(t);
      advance(t + READY_TOLERANCE_MS);
      if (charges === max) {
        if (fullSince !== undefined && t > fullSince) full.push([fullSince, t]);
        fullSince = undefined;
        charges--;
        next = t + recast;
      } else if (charges > 0) charges--;
      else {
        early++;
        next = t + recast;
      }
    }
    shorten(durationMs);
    advance(durationMs);
    if (fullSince !== undefined && durationMs > fullSince)
      full.push([fullSince, durationMs]);
    const held = full.flatMap(([a, b]) => outside(a, b, dead));
    out.push(
      Object.freeze({
        actionId: k.actionId,
        actionIds: Object.freeze(members.map((m) => m.actionId)),
        names: Object.freeze(members.map((m) => m.name)),
        levelCap: k.levelCap,
        recastMs: recast,
        charges: max,
        uses: times.length,
        possible: max + Math.floor(durationMs / recast),
        heldMs: held.reduce((sum, [a, b]) => sum + b - a, 0),
        held: Object.freeze(held.map((h) => Object.freeze(h))),
        early,
        dealsDamage: members.some((m) => m.damage > 0),
      }),
    );
  }
  return Object.freeze(
    out.sort((a, b) => b.heldMs - a.heldMs || a.actionId - b.actionId),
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
