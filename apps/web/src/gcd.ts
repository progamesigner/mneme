import { outside } from "./cooldowns";
import type { SkillRow } from "./report";

// Base GCD lock; skill speed and haste make the real one shorter, so idle time is a lower bound.
export const GCD_LOCK_MS = 2500;

// As xivanalysis (speedStat.ts): log stamps come in batches of about 45 ms, so intervals are bucketed by 45 ms and
// the GCD is the count-weighted mean of the buckets within 2 of the most common one, rounded to 10 ms.
const BATCH_MS = 45;

const BATCH_RADIUS = 2;

export const MIN_GCD_INTERVALS = 10;

const MIN_GCD_MS = 1500;

// A player's GCD scaled to a 2.5 s base, from intervals between consecutive own GCDs that have no death between
// them, each scaled by 2.5 s / the earlier action's gcdMs. Clamped to [1.5 s, 2.5 s]; undefined with too few intervals.
export function estimateGcdMs(
  skills: readonly SkillRow[],
  deathOffsets: readonly number[],
): number | undefined {
  const casts = gcdCasts(skills);
  const batches = new Map<number, number>();
  let intervals = 0;
  for (let i = 1; i < casts.length; i++) {
    const [from, lock] = casts[i - 1] as readonly [number, number];
    const to = (casts[i] as readonly [number, number])[0];
    if (deathOffsets.some((d) => d > from && d <= to)) continue;
    const batch = Math.floor(((to - from) * GCD_LOCK_MS) / lock / BATCH_MS);
    batches.set(batch, (batches.get(batch) ?? 0) + 1);
    intervals++;
  }
  if (intervals < MIN_GCD_INTERVALS) return undefined;
  // The first batch to reach the top count wins, as xivanalysis's reduce does.
  let mode = 0;
  let top = -1;
  for (const [batch, count] of batches)
    if (count > top) {
      mode = batch;
      top = count;
    }
  let sum = 0;
  let count = 0;
  for (let b = mode - BATCH_RADIUS; b <= mode + BATCH_RADIUS; b++) {
    const n = batches.get(b) ?? 0;
    sum += ((b * BATCH_MS + (b + 1) * BATCH_MS - 1) / 2) * n;
    count += n;
  }
  const estimate = Math.round(sum / count / 10) * 10;
  return Math.min(GCD_LOCK_MS, Math.max(MIN_GCD_MS, estimate));
}

// Own GCD casts as [time, lock], in time order.
function gcdCasts(skills: readonly SkillRow[]) {
  return skills
    .filter((k) => k.kind === "gcd")
    .flatMap((k) =>
      (k.starts ?? k.times).map((t) => [t, k.gcdMs || GCD_LOCK_MS] as const),
    )
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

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
export function gcdIdle(
  skills: readonly SkillRow[],
  deathOffsets: readonly number[],
  downtime: readonly (readonly [number, number])[] = [],
): GcdIdle | undefined {
  const estimateMs = estimateGcdMs(skills, deathOffsets);
  // Each lock scaled by the estimate, so a 1.5 s action stays 60% of the player's GCD.
  const casts = gcdCasts(skills).map(
    ([t, lock]) =>
      [
        t,
        Math.round((lock * (estimateMs ?? GCD_LOCK_MS)) / GCD_LOCK_MS),
      ] as const,
  );
  if (casts.length < 2) return undefined;
  let idleMs = 0;
  let skipped = 0;
  let downtimeMs = 0;
  let activeMs = 0;
  const gaps: GcdGap[] = [];
  for (let i = 1; i < casts.length; i++) {
    const [from, lock] = casts[i - 1] as readonly [number, number];
    const to = (casts[i] as readonly [number, number])[0];
    if (deathOffsets.some((d) => d > from && d <= to)) {
      skipped++;
      continue;
    }
    activeMs += outside(from, to, downtime).reduce(
      (sum, [a, b]) => sum + b - a,
      0,
    );
    const raw = Math.max(0, to - from - lock);
    const free = raw === 0 ? [] : outside(from + lock, to, downtime);
    const idle = free.reduce((sum, [a, b]) => sum + b - a, 0);
    downtimeMs += raw - idle;
    idleMs += idle;
    // Downtime splits a gap: each free part is listed on its own, so none is drawn over downtime.
    for (const [a, b] of free)
      if (b - a >= GAP_LIST_MS)
        gaps.push(
          Object.freeze({
            offsetMs: a,
            idleMs: b - a,
            long: b - a >= LONG_GAP_MS,
          }),
        );
  }
  return Object.freeze({
    gcds: casts.length,
    idleMs,
    spanMs: (casts.at(-1)?.[0] ?? 0) - (casts[0]?.[0] ?? 0),
    activeMs,
    gaps: Object.freeze(gaps),
    skipped,
    downtimeMs,
    estimateMs,
  });
}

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
export function badWeaves(
  skills: readonly SkillRow[],
  deathOffsets: readonly number[],
  downtime: readonly (readonly [number, number])[] = [],
): readonly BadWeave[] {
  const estimate = estimateGcdMs(skills, deathOffsets) ?? GCD_LOCK_MS;
  const gcds = skills
    .filter((k) => k.kind === "gcd")
    .flatMap((k) =>
      k.times.map((time, i) => ({
        time,
        start: k.starts?.[i] ?? time,
        castMs: k.castMs?.[i] ?? 0,
        recast: Math.round(((k.gcdMs || GCD_LOCK_MS) * estimate) / GCD_LOCK_MS),
      })),
    )
    .sort((a, b) => a.start - b.start || a.time - b.time);
  const abilities = skills
    .filter((k) => k.kind === "ogcd")
    .flatMap((k) => k.times)
    .filter((t) => !downtime.some(([a, b]) => a <= t && t < b))
    .sort((a, b) => a - b);
  const out: BadWeave[] = [];
  for (let i = 1; i < gcds.length; i++) {
    const lead = gcds[i - 1] as (typeof gcds)[number];
    const next = gcds[i] as (typeof gcds)[number];
    if (deathOffsets.some((d) => d > lead.start && d <= next.start)) continue;
    const weaves = abilities.filter(
      (t) => t >= lead.time && t < next.time,
    ).length;
    const allowed =
      (WEAVE_LIMITS.find(([from]) => lead.castMs >= from)?.[1] ?? 2) -
      (lead.recast < FAST_RECAST_MS ? 1 : 0);
    const down = downtime.reduce(
      (sum, [a, b]) =>
        sum + Math.max(0, Math.min(b, next.start) - Math.max(a, lead.start)),
      0,
    );
    const diff = next.start - lead.start - down;
    if (weaves > allowed && diff > lead.recast)
      out.push({
        fromMs: lead.start,
        toMs: next.start,
        weaves,
        allowed,
        delayMs: diff - lead.recast,
        long: diff - lead.recast >= LONG_GAP_MS,
      });
  }
  return out;
}
