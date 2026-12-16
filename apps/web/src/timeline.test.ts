import { expect, test } from "vitest";
import type { RecapReport } from "./report";
import { hpSteps } from "./timeline";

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
