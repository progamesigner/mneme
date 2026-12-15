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
