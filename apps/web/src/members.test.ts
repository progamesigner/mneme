import { expect, test } from "vitest";
import { memberNumbers } from "./members";

const row = (player: number, abbreviation: string) => ({
  player,
  abbreviation,
});

test("members are numbered 1..n by role (tanks, healers, damage), then job and player id", () => {
  const numbers = memberNumbers([
    [row(12, "BLM"), row(4, "RDM"), row(22, "RPR"), row(33, "MCH")],
    [row(5, "PLD"), row(36, "WAR"), row(35, "WHM"), row(23, "SGE")],
  ]);
  expect([...numbers]).toEqual([
    [5, 1],
    [36, 2],
    [23, 3],
    [35, 4],
    [12, 5],
    [33, 6],
    [4, 7],
    [22, 8],
  ]);
});

test("the same party keeps its numbers whatever the row order, and later members follow", () => {
  const a = memberNumbers([[row(2, "WHM"), row(1, "PLD")]]);
  const b = memberNumbers([[row(1, "PLD"), row(2, "WHM")], [row(9, "DRG")]]);
  expect(a.get(1)).toBe(b.get(1));
  expect(a.get(2)).toBe(b.get(2));
  expect(b.get(9)).toBe(3);
  expect(memberNumbers([]).size).toBe(0);
});
