import { deepFreeze } from "@review/source-act";
import { lastOf, once } from "./memo";
import type { SkillRow } from "./report";
import { during, lengthOf, outside, overlap, type Span } from "./spans";

// Base GCD lock; skill speed and haste make the real one shorter, so idle time is a lower bound.
export const GCD_LOCK_MS = 2500;

// As xivanalysis (speedStat.ts): log stamps come in batches of about 45 ms, so intervals are bucketed by 45 ms and
// the GCD is the count-weighted mean of the buckets within 2 of the most common one, rounded to 10 ms.
const BATCH_MS = 45;

const BATCH_RADIUS = 2;

export const MIN_GCD_INTERVALS = 10;

const MIN_GCD_MS = 1500;

type Gcd = Readonly<{
  start: number;
  at: number;
  castMs: number;
  lock: number;
}>;
// Own GCD casts in the order they began; a pet's skills are never GCDs.
const ownGcds = once((skills: readonly SkillRow[]): readonly Gcd[] =>
  skills
    .filter((k) => k.kind === "gcd")
    .flatMap((k) =>
      k.times.map((at, i) => ({
        start: k.starts?.[i] ?? at,
        at,
        castMs: k.castMs?.[i] ?? 0,
        lock: k.gcdMs || GCD_LOCK_MS,
      })),
    )
    .sort((a, b) => a.start - b.start || a.at - b.at || a.lock - b.lock),
);
// Each GCD with the next one, leaving out the pairs with a death between them.
const gcdPairs = lastOf(
  (skills: readonly SkillRow[], deathOffsets: readonly number[]) =>
    ownGcds(skills).flatMap((next, i, all) => {
      const lead = all[i - 1];
      return lead &&
        !deathOffsets.some((d) => d > lead.start && d <= next.start)
        ? [[lead, next] as const]
        : [];
    }),
);

// A player's GCD scaled to a 2.5 s base, from intervals between consecutive own GCDs that have no death between
// them, each scaled by 2.5 s / the earlier action's gcdMs. Clamped to [1.5 s, 2.5 s]; undefined with too few intervals.
export const estimateGcdMs = lastOf(
  (
    skills: readonly SkillRow[],
    deathOffsets: readonly number[],
  ): number | undefined => {
    const pairs = gcdPairs(skills, deathOffsets);
    if (pairs.length < MIN_GCD_INTERVALS) return undefined;
    const batches = new Map<number, number>();
    for (const [{ start, lock }, next] of pairs) {
      const scaled = ((next.start - start) * GCD_LOCK_MS) / lock;
      const batch = Math.floor(scaled / BATCH_MS);
      batches.set(batch, (batches.get(batch) ?? 0) + 1);
    }
    // The first batch to reach the top count wins, as xivanalysis's reduce does.
    const top = Math.max(...batches.values());
    const mode = [...batches].find(([, n]) => n === top)?.[0] ?? 0;
    let sum = 0;
    let count = 0;
    // Counted by offset, so a crafted share's huge times cannot make the loop endless.
    for (let offset = -BATCH_RADIUS; offset <= BATCH_RADIUS; offset++) {
      const b = mode + offset;
      const n = batches.get(b) ?? 0;
      sum += ((b * BATCH_MS + (b + 1) * BATCH_MS - 1) / 2) * n;
      count += n;
    }
    const estimate = Math.round(sum / count / 10) * 10;
    return Math.min(GCD_LOCK_MS, Math.max(MIN_GCD_MS, estimate));
  },
);
// A lock scaled by the estimate, so a 1.5 s action stays 60% of the player's GCD.
const scaled = (lock: number, estimateMs = GCD_LOCK_MS) =>
  Math.round((lock * estimateMs) / GCD_LOCK_MS);

export const GAP_LIST_MS = 2000;

// Gaps this long may be a phase change or a mechanic that forbids casting; the log cannot tell.
export const LONG_GAP_MS = 10000;

export type GcdGap = Readonly<{
  // When this free part starts, from the window start: the previous GCD's lock end or a downtime's end.
  offsetMs: number;
  idleMs: number;
  long: boolean;
}>;

export type GcdIdle = Readonly<{
  gcds: number;
  // Sum over consecutive own GCDs of the time past the earlier one's lock.
  idleMs: number;
  // From the first to the last GCD.
  spanMs: number;
  // The span without pairs skipped for a death and without downtime: the denominator of GCD uptime.
  activeMs: number;
  // Parts of gaps outside downtime, each of at least GAP_LIST_MS, in time order.
  gaps: readonly GcdGap[];
  // Pairs with a death of the player between them; not counted.
  skipped: number;
  // Idle time left out because it fell in downtime.
  downtimeMs: number;
  // The player's estimated GCD at a 2.5 s base (estimateGcdMs); undefined when 2.5 s was used.
  estimateMs: number | undefined;
}>;

// Idle time between a player's own GCDs; undefined with fewer than two. deathOffsets: the player's deaths;
// downtime: sorted spans (window.downtime) whose part of each gap is not idle.
export const gcdIdle = lastOf(
  (
    skills: readonly SkillRow[],
    deathOffsets: readonly number[],
    downtime: readonly Span[] = [],
  ): GcdIdle | undefined => {
    const estimateMs = estimateGcdMs(skills, deathOffsets);
    const casts = ownGcds(skills);
    const [first] = casts;
    const last = casts.at(-1);
    if (!first || !last || casts.length < 2) return undefined;
    const pairs = gcdPairs(skills, deathOffsets);
    let idleMs = 0;
    let downtimeMs = 0;
    let activeMs = 0;
    const gaps: GcdGap[] = [];
    for (const [lead, { start: to }] of pairs) {
      activeMs += to - lead.start - overlap(downtime, lead.start, to);
      const from = lead.start + scaled(lead.lock, estimateMs);
      if (to <= from) continue;
      // Downtime splits a gap: each free part is listed on its own, so none is drawn over downtime.
      const free = outside(from, to, downtime);
      const idle = lengthOf(free);
      downtimeMs += to - from - idle;
      idleMs += idle;
      for (const [a, b] of free)
        if (b - a >= GAP_LIST_MS)
          gaps.push({ offsetMs: a, idleMs: b - a, long: b - a >= LONG_GAP_MS });
    }
    return deepFreeze({
      gcds: casts.length,
      idleMs,
      spanMs: last.start - first.start,
      activeMs,
      gaps,
      skipped: casts.length - 1 - pairs.length,
      downtimeMs,
      estimateMs,
    });
  },
);

// As xivanalysis (AlwaysBeCasting/Weaving.tsx): abilities allowed after a GCD by its cast time (from 0, 1 s, 2.5 s),
// one fewer when its recast is under 1.8 s.
const WEAVE_LIMITS: readonly (readonly [number, number])[] = [
  [2500, 0],
  [1000, 1],
  [0, 2],
];

const FAST_RECAST_MS = 1800;

export type BadWeave = Readonly<{
  // Start of the leading GCD and of the next one, from the window start.
  fromMs: number;
  toMs: number;
  weaves: number;
  allowed: number;
  // How much later the next GCD began than the leading GCD's recast allows (downtime left out).
  delayMs: number;
  // A delay of LONG_GAP_MS or more is more likely a mechanic than the weaving.
  long: boolean;
}>;

// Windows between consecutive own GCDs with more own abilities than allowed and a gap longer than the leading
// GCD's recast (its gcdMs scaled by the player's estimated GCD). Pairs with a death between them are skipped,
// and abilities and time inside downtime do not count.
export const badWeaves = lastOf(
  (
    skills: readonly SkillRow[],
    deathOffsets: readonly number[],
    downtime: readonly Span[] = [],
  ): readonly BadWeave[] => {
    const estimateMs = estimateGcdMs(skills, deathOffsets);
    const abilities = skills
      .filter((k) => k.kind === "ogcd")
      .flatMap((k) => k.times)
      .filter((t) => !during(downtime, t))
      .sort((a, b) => a - b);
    let next = 0;
    return gcdPairs(skills, deathOffsets).flatMap(([lead, following]) => {
      while ((abilities[next] ?? Infinity) < lead.at) next++;
      const { start: fromMs } = lead;
      const { start: toMs } = following;
      let weaves = 0;
      while ((abilities[next + weaves] ?? Infinity) < following.at) weaves++;
      const recast = scaled(lead.lock, estimateMs);
      const allowed =
        (WEAVE_LIMITS.find(([from]) => lead.castMs >= from)?.[1] ?? 2) -
        (recast < FAST_RECAST_MS ? 1 : 0);
      const delayMs = toMs - fromMs - overlap(downtime, fromMs, toMs) - recast;
      return weaves > allowed && delayMs > 0
        ? [
            {
              fromMs,
              toMs,
              weaves,
              allowed,
              delayMs,
              long: delayMs >= LONG_GAP_MS,
            },
          ]
        : [];
    });
  },
);
