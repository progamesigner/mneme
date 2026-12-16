import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { esteemWindows } from "./drk";
import { skills } from "./test-fixtures";

const PETS = [17904, 25881, 17908, 17909, 36933, 17907];
const scorn = (at: number): OwnStatus => ({
  kind: "add",
  effectId: 3837,
  self: true,
  targetId: "10000001",
  at,
  durationMs: 30000,
  count: 0,
});

test("Esteem: every action once is full; a missing Edge of Shadow made up by a second Bloodspiller still is", () => {
  const rows = skills(
    [
      [17904, 2000],
      [25881, 4000],
      [17908, 6000],
      [17909, 8000],
      [36933, 10000],
      [17904, 122000],
      [25881, 124000],
      [17909, 126000],
      [17909, 128000],
      [36933, 130000],
      [17904, 242000],
      [17908, 244000],
      [17909, 246000],
      [36933, 248000],
    ],
    [],
    PETS,
  );
  const windows = esteemWindows(
    rows,
    [scorn(1000), scorn(121000), scorn(241000)],
    300000,
  );
  expect(windows.map((w) => [w.start, w.end, w.uses, w.full])).toEqual([
    [1000, 121000, [1, 1, 1, 1, 1], true],
    [121000, 241000, [1, 1, 0, 2, 1], true],
    [241000, 300000, [1, 0, 1, 1, 1], false],
  ]);
});

test("Esteem counts only pet casts", () => {
  const rows = skills([[17904, 2000]], []);
  expect(esteemWindows(rows, [scorn(1000)], 30000)[0]?.uses).toEqual([
    0, 0, 0, 0, 0,
  ]);
});
