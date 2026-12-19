import { expect, test } from "vitest";
import type { RecapReport } from "./report";
import { hpSteps, isTap, panRange, rankMoves, zoomRange } from "./timeline";

const entry = (offsetMs: number, hp?: number, maxHp = 100) =>
  ({ offsetMs, hp, maxHp }) as unknown as RecapReport;

test("HP steps hold each logged share until the next line, then drop to 0 at death", () => {
  expect(hpSteps([], 15000)).toEqual([]);
  expect(
    hpSteps([entry(-12000, 80), entry(-6000), entry(-3000, 40)], 15000),
  ).toEqual([
    [0.2, 0.8],
    [0.8, 0.8],
    [0.8, 0.4],
    [1, 0.4],
    [1, 0],
  ]);
});

test("HP steps clip lines before the range and HP above the maximum", () => {
  expect(hpSteps([entry(-20000, 120), entry(-1500, 50)], 15000)).toEqual([
    [0, 1],
    [0.9, 1],
    [0.9, 0.5],
    [1, 0.5],
    [1, 0],
  ]);
});

test("axis ticks use the smallest round step that keeps at most the given count", async () => {
  const { axisTicks } = await import("./timeline");
  expect(axisTicks(522000, 10)).toEqual([
    0, 60000, 120000, 180000, 240000, 300000, 360000, 420000, 480000,
  ]);
  expect(axisTicks(90000, 8)).toEqual([
    0, 15000, 30000, 45000, 60000, 75000, 90000,
  ]);
  expect(axisTicks(649000, 6)).toEqual([
    0, 120000, 240000, 360000, 480000, 600000,
  ]);
  expect(axisTicks(0, 6)).toEqual([0]);
});

// A shared report's times come from whoever made the link, so the span can be anything.
test("axis ticks stay within the count for any span", async () => {
  const { axisTicks } = await import("./timeline");
  expect(axisTicks(5_400_000, 8)).toEqual([
    0, 1200000, 2400000, 3600000, 4800000,
  ]);
  for (const span of [1e9, 1e15, Number.MAX_VALUE])
    expect(axisTicks(span, 8).length).toBeLessThanOrEqual(8);
  for (const span of [-1, Number.NaN, Number.POSITIVE_INFINITY])
    expect(axisTicks(span, 8).length).toBeLessThanOrEqual(1);
});

test("pinching in shrinks the range around the pinch center and keeps that moment under the fingers", () => {
  // No range yet: the whole 100 s window; 2x in around 50 s gives 25-75 s.
  expect(zoomRange(undefined, 100000, 50000, 2)).toEqual([25000, 75000]);
  // The point at 1/4 of the range stays at 1/4 of the new range.
  expect(zoomRange([20000, 60000], 100000, 30000, 2)).toEqual([25000, 45000]);
});

test("pinching out widens the range, clamps it to the window and clears it at full length", () => {
  expect(zoomRange([40000, 60000], 100000, 50000, 0.5)).toEqual([30000, 70000]);
  expect(zoomRange([10000, 30000], 100000, 10000, 0.5)).toEqual([10000, 50000]);
  expect(zoomRange([10000, 30000], 100000, 20000, 0.1)).toBeUndefined();
  expect(zoomRange([0, 100000], 100000, 50000, 1)).toBeUndefined();
});

test("zooming in stops at the minimum width and stays inside the window", () => {
  expect(zoomRange([40000, 44000], 100000, 42000, 100)).toEqual([41000, 43000]);
  expect(zoomRange([0, 4000], 100000, 0, 100)).toEqual([0, 2000]);
  expect(zoomRange(undefined, 100000, 100000, 4)).toEqual([75000, 100000]);
  // A window shorter than the minimum keeps its whole length (no range).
  expect(zoomRange(undefined, 1500, 700, 3)).toBeUndefined();
});

test("panning moves the range by the drag and keeps its width at the window edges", () => {
  expect(panRange([20000, 40000], 100000, 5000)).toEqual([25000, 45000]);
  expect(panRange([20000, 40000], 100000, -50000)).toEqual([0, 20000]);
  expect(panRange([20000, 40000], 100000, 90000)).toEqual([80000, 100000]);
});

test("a tap is a short touch that barely moved", () => {
  expect(isTap(2, 3, 120)).toBe(true);
  expect(isTap(12, 0, 120)).toBe(false);
  expect(isTap(0, 0, 700)).toBe(false);
});

test("rankMoves gives each moved player's places up (positive) or down", () => {
  expect([...rankMoves([1, 2, 3], [3, 1, 2])]).toEqual([
    [3, 2],
    [1, -1],
    [2, -1],
  ]);
  expect(rankMoves([1, 2, 3], [1, 2, 3]).size).toBe(0);
  // A player only in one order has no move.
  expect([...rankMoves([1, 2], [3, 2, 1])]).toEqual([[1, -2]]);
});
