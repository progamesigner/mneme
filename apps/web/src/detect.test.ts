import { expect, test } from "vitest";
import { guessGame, KNOWN_UNTIL, RELEASED, regionOfWorld } from "./detect";
import { RELEASES } from "./patch";

const day = (text: string, hour = 12) =>
  Date.parse(`${text}T${String(hour).padStart(2, "0")}:00:00Z`);
const TC = 4031;
const at = (date: string, worlds: readonly number[] = [TC], until = date) =>
  guessGame(worlds, day(date), day(until));

test("every version of every region has a release date, in order, before the date the list is good until", () => {
  expect(Object.keys(RELEASED).sort()).toEqual(Object.keys(RELEASES).sort());
  for (const [region, dates] of Object.entries(RELEASED)) {
    expect(dates.map(([v]) => v)).toEqual(RELEASES[region]?.map(([v]) => v));
    const times = [...dates.map(([, d]) => d), KNOWN_UNTIL[region] ?? ""];
    expect(times.every((d) => /^\d{4}-\d\d-\d\d$/.test(d))).toBe(true);
    expect(times).toEqual([...times].sort());
  }
});

test("a home world tells the region; test servers and broken ids tell nothing", () => {
  const regions = [21, 99, 400, 411, 1042, 1201, 2075, 2081, 4028, 4035];
  expect(regions.map(regionOfWorld)).toEqual([
    ...Array(4).fill("Global"),
    ...Array(2).fill("Chinese"),
    ...Array(2).fill("Korean"),
    ...Array(2).fill("TraditionalChinese"),
  ]);
  for (const id of [0, 1, 1041, 2000, 4000, 4027, 4036, 40173, 65535])
    expect([id, regionOfWorld(id)]).toEqual([id, undefined]);
});

test("the same day is a different version in each region", () => {
  const date = "2026-12-13";
  expect(at(date)).toEqual({ region: "TraditionalChinese", version: "7.3" });
  expect(at(date, [45])).toEqual({ region: "Global", version: "7.5" });
  expect(at(date, [1167])).toEqual({ region: "Chinese", version: "7.5" });
  expect(at("2026-01-10", [2075])).toEqual({
    region: "Korean",
    version: "7.3",
  });
});

test("the region is that of most players whose world is known", () => {
  expect(at("2026-12-13", [TC, TC, 45, 40173, 40174, 40175])).toEqual({
    region: "TraditionalChinese",
    version: "7.3",
  });
  expect(at("2026-12-13", [TC, 45])).toBeUndefined();
  expect(at("2026-12-13", [40173])).toBeUndefined();
  expect(at("2026-12-13", [])).toBeUndefined();
});

test("each version runs from the day after its release to the day before the next; a log that touches a release day is not guessed", () => {
  for (const [region, world] of [
    ["Global", 45],
    ["Chinese", 1167],
    ["Korean", 2075],
    ["TraditionalChinese", TC],
  ] as const) {
    const dates = RELEASED[region] ?? [];
    dates.forEach(([version, from], i) => {
      const next = dates[i + 1]?.[1] ?? KNOWN_UNTIL[region] ?? "";
      const first = day(from, 0) + 86_400_000;
      const last = day(next, 0) - 1;
      const guess = { region, version };
      expect(guessGame([world], first, last)).toEqual(guess);
      expect(guessGame([world], first - 1, first)).toBeUndefined();
      expect(guessGame([world], last, last + 1)).toBeUndefined();
    });
  }
});

test("a log from before 7.0, or from after the list ends, is not guessed", () => {
  expect(at("2024-06-01", [45])).toBeUndefined();
  expect(at("2030-01-01")).toBeUndefined();
});
