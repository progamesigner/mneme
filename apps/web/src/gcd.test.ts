import { expect, test } from "vitest";
import { outside } from "./cooldowns";
import { GAP_LIST_MS, gcdIdle, LONG_GAP_MS } from "./gcd";
import type { SkillRow } from "./report";

// Instant GCDs with a 2.5 s lock at these times (ms); too few intervals for an estimate, so the lock stays 2.5 s.
const gcds = (times: number[]) =>
  [{ kind: "gcd", times, gcdMs: 2500 }] as unknown as SkillRow[];
const listed = (times: number[], downtime: [number, number][]) =>
  gcdIdle(gcds(times), [], downtime)?.gaps.map((g) => [
    g.offsetMs,
    g.offsetMs + g.idleMs,
    g.long,
  ]);

test("a gap that starts in downtime is placed where the player is free again", () => {
  // GCDs at 41.5 and 49 s; the lock ends at 44 s, inside the 42–47 s transition.
  expect(listed([41500, 49000], [[42000, 47000]])).toEqual([
    [47000, 49000, false],
  ]);
});

test("downtime inside a gap leaves the part before it and the part after it", () => {
  expect(listed([0, 20000], [[6000, 12000]])).toEqual([
    [2500, 6000, false],
    [12000, 20000, false],
  ]);
});

test("a gap that touches two stretches of downtime lists each free part", () => {
  expect(
    listed(
      [0, 30000],
      [
        [5000, 8000],
        [12000, 25000],
      ],
    ),
  ).toEqual([
    [2500, 5000, false],
    [8000, 12000, false],
    [25000, 30000, false],
  ]);
});

test("a part too short to list is left out, while the total still counts it", () => {
  // Free parts 2.5–4 s (1.5 s, unlisted) and 10–14 s.
  const idle = gcdIdle(gcds([0, 14000]), [], [[4000, 10000]]);
  expect(idle?.gaps.map((g) => [g.offsetMs, g.idleMs])).toEqual([
    [10000, 4000],
  ]);
  expect(idle?.idleMs).toBe(5500);
});

test("downtime covering the whole gap lists nothing", () => {
  expect(listed([0, 20000], [[1000, 21000]])).toEqual([]);
});

test("without downtime a gap is one part from the lock's end to the next GCD", () => {
  expect(listed([0, 2500, 20000], [])).toEqual([[5000, 20000, true]]);
});

// A small seeded generator, so a failure repeats.
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("every listed gap lies between two GCDs, outside downtime, and its totals match the free time", () => {
  for (let run = 0; run < 500; run++) {
    const next = random(run + 1);
    const times: number[] = [];
    let t = Math.floor(next() * 5000);
    for (let n = 2 + Math.floor(next() * 12); n > 0; n--) {
      times.push(t);
      t += 2500 + Math.floor(next() * 3) * Math.floor(next() * 15000);
    }
    const downtime: [number, number][] = [];
    let d = Math.floor(next() * 20000);
    while (d < t) {
      const end = d + 500 + Math.floor(next() * 12000);
      downtime.push([d, end]);
      d = end + 500 + Math.floor(next() * 20000);
    }
    const idle = gcdIdle(gcds(times), [], downtime);
    if (!idle) throw Error("two or more GCDs give a result");
    let free = 0;
    for (let i = 1; i < times.length; i++)
      for (const [a, b] of outside(
        (times[i - 1] as number) + 2500,
        times[i] as number,
        downtime,
      ))
        free += b - a;
    expect(idle.idleMs).toBe(free);
    for (const g of idle.gaps) {
      const to = g.offsetMs + g.idleMs;
      expect(g.idleMs).toBeGreaterThanOrEqual(GAP_LIST_MS);
      expect(g.long).toBe(g.idleMs >= LONG_GAP_MS);
      expect(downtime.some(([a, b]) => g.offsetMs < b && a < to)).toBe(false);
      expect(
        times.some((x, i) => {
          const y = times[i + 1];
          return y !== undefined && x + 2500 <= g.offsetMs && to <= y;
        }),
      ).toBe(true);
    }
  }
});
