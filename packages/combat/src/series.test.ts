import { expect, test } from "vitest";
import { type ActorId, summarizeWindows, type WindowInput } from "./index";
import { damageSeries, seriesWindows } from "./series";

const a = 1 as ActorId;
const b = 2 as ActorId;
const hit = (actor: ActorId, timeMs: number, amount: number) => ({
  actor,
  timeMs,
  amount,
});

test("damage goes into 1 s buckets from the start; grace hits land in the last bucket", () => {
  const series = damageSeries(
    [
      hit(a, 1000, 5), // bucket 0
      hit(a, 1999, 1), // bucket 0
      hit(b, 2000, 7), // bucket 1
      hit(a, 3500, 2), // bucket 2 (end 3500, 2.5 s -> 3 buckets)
      hit(b, 4000, 3), // 500 ms after the end: last bucket
      hit(b, 4001, 100), // past the grace: dropped
      hit(a, 999, 100), // before the start: dropped
    ],
    1000,
    3500,
    500,
    1000,
  );
  expect(series).toEqual({
    bucketMs: 1000,
    actors: [
      { actor: 1, buckets: [6, 0, 2] },
      { actor: 2, buckets: [0, 7, 3] },
    ],
  });
  expect(Object.isFrozen(series.actors[0]?.buckets)).toBe(true);
});

test("actors are sorted by id and a short window still has one bucket", () => {
  const series = damageSeries([hit(b, 10, 1), hit(a, 11, 2)], 10, 12, 0, 1000);
  expect(series.actors.map((s) => [s.actor, s.buckets])).toEqual([
    [1, [2]],
    [2, [1]],
  ]);
});

// Mulberry32, so failures reproduce.
function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

test("bucket sums equal each summary row and the window total on random windows", () => {
  let windows = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(seed);
    const items: WindowInput[] = [];
    for (let w = 1; w <= 3; w++) {
      const startMs = 1000 * w * 100 + r(1000);
      const endMs = startMs + 1 + r(30000);
      for (let i = r(60); i > 0; i--)
        items.push({
          type: "damage",
          windowId: w,
          actor: (1 + r(5)) as ActorId,
          timeMs: startMs - 600 + r(endMs - startMs + 1700),
          amount: r(100000),
        });
      if (r(4) === 0)
        items.push({ type: "member", windowId: w, actor: 9 as ActorId });
      items.push({ type: "window", windowId: w, startMs, endMs });
    }
    const series = new Map(
      [...seriesWindows(items)].map((s) => [s.windowId, s]),
    );
    for (const result of summarizeWindows(items)) {
      const found = series.get(result.windowId);
      if (result.skills.status !== "summary") {
        expect(found).toBeUndefined();
        continue;
      }
      windows++;
      const { summary } = result.skills;
      const sum = (actor: number) =>
        found?.actors
          .find((s) => s.actor === actor)
          ?.buckets.reduce((x, y) => x + y, 0) ?? 0;
      for (const row of summary.rows) expect(sum(row.actor)).toBe(row.damage);
      const total = (found?.actors ?? []).reduce(
        (x, s) => x + s.buckets.reduce((p, q) => p + q, 0),
        0,
      );
      expect(total).toBe(summary.damage);
      const length = Math.max(
        1,
        Math.ceil(((result.endMs as number) - result.startMs) / 1000),
      );
      for (const s of found?.actors ?? [])
        expect(s.buckets.length).toBe(length);
    }
  }
  expect(windows).toBeGreaterThan(300);
});
