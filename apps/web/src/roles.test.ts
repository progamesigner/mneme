import { expect, test } from "vitest";
import { roleOf } from "./roles";

test("tanks, healers and everyone else", () => {
  expect(["PLD", "WAR", "DRK", "GNB", "GLA"].map(roleOf)).toEqual(
    Array(5).fill("tank"),
  );
  expect(["WHM", "SCH", "AST", "SGE", "CNJ"].map(roleOf)).toEqual(
    Array(5).fill("healer"),
  );
  expect(["MNK", "BLM", "PCT", "unknown"].map(roleOf)).toEqual(
    Array(4).fill("dps"),
  );
});
