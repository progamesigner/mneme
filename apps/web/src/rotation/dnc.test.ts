import { expect, test } from "vitest";
import type { SkillRow } from "../report";
import { dncDances } from "./dnc";
import { skills } from "./test-fixtures";

const withMiss = (rows: SkillRow[], id: number, index: number): SkillRow[] =>
  rows.map((r) =>
    r.actionId === id
      ? { ...r, hit: r.hit.map((h, i) => (i === index ? false : h)) }
      : r,
  );

test("dances: a full finish is clean; a short one, a missed finish and extra moves are flagged", () => {
  const rows = withMiss(
    skills(
      [
        [15997, 1000],
        [15999, 2500],
        [16000, 3500],
        [16192, 4500],
        [15998, 10000],
        [15999, 11500],
        [16194, 13000],
        [15997, 40000],
        [15999, 41500],
        [16000, 42500],
        [16001, 43500],
        [16192, 44500],
        [15997, 70000],
        [16192, 73000],
      ],
      [],
    ),
    16192,
    2,
  );
  const dances = dncDances(rows, [], [], 120000);
  expect(
    dances.map((d) => [
      d.at,
      d.finish,
      d.moves,
      d.missed,
      d.unclean,
      d.extraMoves,
      d.zeroStep,
    ]),
  ).toEqual([
    [1000, 16192, 2, false, false, false, false],
    [10000, 16194, 1, false, true, false, false],
    [40000, 16192, 3, false, false, true, false],
    [70000, 16192, 0, true, false, false, false],
  ]);
});

test("a zero-step finish, a death mid-dance and a dance the pull end cut short", () => {
  const dances = dncDances(
    skills(
      [
        [15997, 1000],
        [16003, 2500],
        [15998, 20000],
        [15999, 21500],
        [15998, 50000],
        [16193, 52000],
      ],
      [],
    ),
    [22000],
    [],
    55000,
  );
  expect(dances.map((d) => [d.at, d.finish, d.unclean, d.zeroStep])).toEqual([
    [1000, 16003, true, true],
    [20000, undefined, false, false],
    [50000, 16193, false, false],
  ]);
});
