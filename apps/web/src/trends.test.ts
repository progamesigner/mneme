import { expect, test } from "vitest";
import { type FileWindow, groupWindows } from "./report";
import { fightName, fightTrends, listFights } from "./trends";

const w = (
  key: string,
  startMs: number,
  visit: number,
  outcome: string,
  target?: [string, number],
  zone = 7,
  status = "summary",
) =>
  ({
    key,
    startMs,
    visit,
    outcome,
    status,
    zone: { id: zone, name: `Z${zone}` },
    progress: target && { name: target[0], hp: target[1], maxHp: 100 },
  }) as unknown as FileWindow;

test("pulls of one zone and main target join across visits and files, in start order", () => {
  // Two files: groups come sorted by start, as groupFiles gives them.
  const groups = [
    ...groupWindows([
      w("0:1", 10, 1, "wipe", ["Boss", 80]),
      w("0:2", 20, 1, "wipe", ["Boss", 30]),
    ]),
    ...groupWindows([w("1:1", 15, 5, "unknown", ["Boss", 60])]),
    ...groupWindows([
      w("1:2", 40, 9, "clear", ["Boss", 0]),
      w("1:3", 50, 9, "wipe", ["Boss", 20]),
    ]),
  ].sort((a, b) => a.startMs - b.startMs);
  const trends = fightTrends(groups);
  const trend = trends.get("1:2");
  expect(trend?.pulls.map((p) => [p.window.key, p.number])).toEqual([
    ["0:1", 1],
    ["1:1", 2],
    ["0:2", 3],
    ["1:2", 4],
    ["1:3", 5],
  ]);
  expect(trend?.pulls.map((p) => p.remaining)).toEqual([0.8, 0.6, 0.3, 0, 0.2]);
  expect([
    trend?.target,
    trend?.zone?.id,
    trend?.bestWipe,
    trend?.firstClear,
  ]).toEqual(["Boss", 7, 0.2, 4]);
  // Every pull of the fight maps to the same trend object.
  for (const k of ["0:1", "0:2", "1:1", "1:3"])
    expect(trends.get(k)).toBe(trend);
});

test("other targets, other zones, unsummarized pulls and single pulls have no trend", () => {
  const trends = fightTrends(
    groupWindows([
      w("a", 1, 1, "wipe", ["Boss", 50]),
      w("b", 2, 1, "wipe", ["Add", 50]),
      w("c", 3, 1, "wipe", ["Boss", 40], 8),
      w("d", 4, 1, "wipe", ["Boss", 30], 7, "no-skill-data"),
      w("e", 5, 1, "unknown"),
      w("f", 6, 1, "wipe", ["Boss", 10]),
    ]),
  );
  expect([...trends.keys()]).toEqual(["a", "f"]);
  expect(trends.get("a")?.pulls.map((p) => p.window.key)).toEqual(["a", "f"]);
  expect([trends.get("a")?.bestWipe, trends.get("a")?.firstClear]).toEqual([
    0.1,
    undefined,
  ]);
});

test("a fight without wipes has no best wipe", () => {
  const trend = fightTrends(
    groupWindows([
      w("a", 1, 1, "clear", ["Boss", 0]),
      w("b", 2, 1, "unknown", ["Boss", 40]),
    ]),
  ).get("b");
  expect([trend?.bestWipe, trend?.firstClear]).toEqual([undefined, 1]);
});

test("the fight list keeps single pulls and pulls without a zone or target, ordered by first pull", () => {
  const fights = listFights(
    groupWindows([
      w("a", 1, 1, "wipe", ["Boss", 50]),
      w("b", 2, 1, "unknown", ["Add", 50]),
      w("c", 3, 1, "unknown"),
      w("d", 4, 1, "wipe", ["Boss", 30], 7, "no-skill-data"),
      w("e", 5, 1, "clear", ["Boss", 0]),
    ]),
  );
  expect(fights.map((f) => f.pulls.map((p) => p.window.key))).toEqual([
    ["a", "e"],
    ["b"],
    ["c"],
  ]);
  expect([fights[0]?.bestWipe, fights[0]?.firstClear]).toEqual([0.5, 2]);
  expect(fights[2]?.target).toBe("");
});

test("a fight list narrowed to one file keeps only that file's pulls and drops empty fights", async () => {
  const { onlyFile } = await import("./trends");
  const pull = (file: number, number: number) => ({
    window: { file },
    number,
    remaining: 0,
  });
  const fights = [
    {
      zone: undefined,
      target: "a",
      bestWipe: undefined,
      firstClear: undefined,
      pulls: [pull(0, 1), pull(1, 2)],
    },
    {
      zone: undefined,
      target: "b",
      bestWipe: undefined,
      firstClear: undefined,
      pulls: [pull(0, 1)],
    },
  ];
  const one = onlyFile(fights, 1);
  expect(one.map((f) => f.target)).toEqual(["a"]);
  expect(one[0]?.pulls.map((p) => p.number)).toEqual([2]);
  expect(onlyFile(fights, undefined)).toBe(fights);
});

// A wipe the log shows no boss HP for was not a wipe at 0% left; it must not become the fight's best wipe.
test("a wipe without the boss's HP has no remaining share and is no best wipe", () => {
  const noHp = (key: string, startMs: number) =>
    ({
      ...w(key, startMs, 1, "wipe", ["Boss", 0]),
      progress: { name: "Boss", hp: 0, maxHp: 0 },
    }) as unknown as FileWindow;
  const fights = listFights(
    groupWindows([
      w("a", 1, 1, "wipe"),
      w("b", 2, 1, "wipe", ["Boss", 40]),
      noHp("c", 3),
    ]),
  );
  expect(fights.map((f) => f.bestWipe)).toEqual([undefined, 0.4]);
  expect(fights.map((f) => f.pulls.map((p) => p.remaining))).toEqual([
    [undefined],
    [0.4, undefined],
  ]);
});

test("a fight is named by its zone, and by its target too only when the zone has another fight", () => {
  const fights = listFights(
    groupWindows([
      w("0:1", 10, 1, "wipe", ["Boss", 80], 7),
      w("0:2", 20, 2, "wipe", ["Left", 50], 8),
      w("0:3", 30, 3, "clear", ["Right", 0], 8),
      w("0:4", 40, 4, "unknown", undefined, 9),
    ]),
  );
  expect(fights.map((f) => fightName(f, fights, "?", ": "))).toEqual([
    "Z7",
    "Z8: Left",
    "Z8: Right",
    "Z9",
  ]);
  const zoneless = { ...fights[0], zone: undefined } as (typeof fights)[0];
  expect(fightName(zoneless, [zoneless], "?", ": ")).toBe("?");
});
