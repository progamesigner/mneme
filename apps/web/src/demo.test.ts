import { expect, test } from "vitest";
import { sample } from "./demo";

test("switching windows changes the leader without modifying previous results", () => {
  const full = sample(2000);
  const opening = sample(1000);
  if (full.isErr || opening.isErr) throw Error("Invalid demo");
  expect(Object.isFrozen(full.value)).toBe(true);
  expect(Object.isFrozen(full.value.rows)).toBe(true);
  expect(full.value.rows.every(Object.isFrozen)).toBe(true);
  expect(full.value.rows[0]?.actor).toBe(2);
  expect(opening.value.rows[0]?.actor).toBe(1);
  expect(full.value.rows.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(
    1,
  );
});
