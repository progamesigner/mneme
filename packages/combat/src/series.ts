import {
  type ActorId,
  closedWindows,
  type Damage,
  END_GRACE_MS,
  type WindowInput,
  type WindowResult,
} from "./index";

export type ActorSeries = Readonly<{
  actor: ActorId;
  // Damage per bucket from the window start.
  buckets: readonly number[];
}>;
export type Series = Readonly<{
  bucketMs: number;
  // Sorted by actor; only actors with a counted row.
  actors: readonly ActorSeries[];
}>;
export type WindowSeries = Series & Readonly<{ windowId: number }>;

// Splits [startMs, endMs] into ceil((end - start) / bucketMs) buckets (at least one) and adds each row stamped in
// [startMs, endMs + graceMs] to bucket floor((t - start) / bucketMs), capped at the last one, so every row that
// summarize counts lands in exactly one bucket. The caller checks startMs < endMs.
export function damageSeries(
  events: readonly Damage[],
  startMs: number,
  endMs: number,
  graceMs: number,
  bucketMs: number,
): Series {
  const count = Math.max(1, Math.ceil((endMs - startMs) / bucketMs));
  const byActor = new Map<ActorId, number[]>();
  for (const { actor, timeMs, amount } of events) {
    if (timeMs < startMs || timeMs > endMs + graceMs) continue;
    let buckets = byActor.get(actor);
    if (buckets === undefined) {
      buckets = new Array<number>(count).fill(0);
      byActor.set(actor, buckets);
    }
    const i = Math.min(count - 1, Math.floor((timeMs - startMs) / bucketMs));
    buckets[i] = (buckets[i] as number) + amount;
  }
  const actors = [...byActor]
    .sort((x, y) => x[0] - y[0])
    .map(([actor, buckets]) =>
      Object.freeze({ actor, buckets: Object.freeze(buckets) }),
    );
  return Object.freeze({ bucketMs, actors: Object.freeze(actors) });
}

// The series of a window that closed with these damage rows; undefined without rows or a positive span.
export function windowSeries(
  { windowId, startMs, endMs }: Omit<WindowResult, "skills">,
  rows: readonly Damage[] | undefined,
  bucketMs = 1000,
): WindowSeries | undefined {
  if (rows === undefined || endMs === undefined) return undefined;
  if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs))
    return undefined;
  if (startMs >= endMs) return undefined;
  const series = damageSeries(rows, startMs, endMs, END_GRACE_MS, bucketMs);
  return Object.freeze({ windowId, ...series });
}

// Per window with a summary: damage per actor per bucket over the same rows and range summarizeWindows counts.
export function* seriesWindows(
  items: Iterable<WindowInput>,
  bucketMs = 1000,
): Generator<WindowSeries, void, undefined> {
  for (const { window, rows } of closedWindows(items)) {
    const series = windowSeries(window, rows, bucketMs);
    if (series) yield series;
  }
}
