import { expect, test } from "vitest";
import { jobAbbreviation, jobAbbreviations } from "./job-abbreviations";

test("codes 1 to 43 each have a distinct three-letter abbreviation; 0 and others have none", () => {
  const seen = new Set<string>();
  for (let code = 1; code <= 43; code++) {
    const abbreviation = jobAbbreviation(code);
    expect(abbreviation).toMatch(/^[A-Z]{3}$/);
    seen.add(abbreviation ?? "");
  }
  expect(seen.size).toBe(43);
  expect(jobAbbreviation(0)).toBeUndefined();
  expect(jobAbbreviation(44)).toBeUndefined();
  expect(jobAbbreviation(-1)).toBeUndefined();
  expect(jobAbbreviation(1.5)).toBeUndefined();
});

test("spot checks against cactbot nameToJobEnum", () => {
  expect([19, 21, 24, 31, 38, 42].map(jobAbbreviation)).toEqual([
    "PLD",
    "WAR",
    "WHM",
    "MCH",
    "DNC",
    "PCT",
  ]);
});

test("the table is frozen", () => {
  expect(Object.isFrozen(jobAbbreviations)).toBe(true);
});
