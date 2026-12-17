import { describe, expect, test } from "vitest";
import { decodeActEvents } from "./events";
import {
  downtimeSpans,
  type EnemyEvent,
  type TargetToggle,
} from "./targetable";
import { windowsOf } from "./test-log";

const encoder = new TextEncoder();
const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const combat = (ms: number, on: boolean) => `260|${at(ms)}|${+on}|${+on}|1|1|c`;
const toggle = (ms: number, id: string, flag: string) =>
  `34|${at(ms)}|${id}|N|${id}|Boss|${flag}|c`;
const run = (...lines: string[]) => windowsOf("targetable", lines);
const T = (targetId: string, timeMs: number, targetable: boolean) =>
  ({ targetId, timeMs, targetable, targetName: "" }) as TargetToggle;
const E = (targetId: string, timeMs: number, kind: EnemyEvent["kind"]) =>
  ({ targetId, timeMs, kind, targetName: "" }) as EnemyEvent;
// Only the [from, to] pairs.
const spans = (
  toggles: readonly TargetToggle[],
  enemies: readonly string[],
  startMs: number,
  endMs: number,
  lifecycle: readonly EnemyEvent[] = [],
) =>
  downtimeSpans(toggles, lifecycle, enemies, startMs, endMs).map((s) => [
    s.fromMs,
    s.toMs,
  ]);

describe("targetability", () => {
  test("keeps 34 lines on enemies inside the window and its end grace", () => {
    const [w, ...rest] = run(
      toggle(500, "40000001", "00"), // before the window
      combat(1000, true),
      toggle(2000, "40000001", "00"),
      toggle(3000, "4000abcd", "01"), // lower-case hex is normalized
      toggle(3500, "10000001", "00"), // a player: dropped
      toggle(3600, "40000001", "02"), // not a toggle: raw
      combat(5000, false),
    );
    expect(rest).toEqual([]);
    expect(
      w?.toggles.map((t) => [
        t.targetId,
        t.targetable,
        t.timeMs - (w?.startMs ?? 0),
        t.targetName,
      ]),
    ).toEqual([
      ["40000001", false, 1000, "Boss"],
      ["4000ABCD", true, 2000, "Boss"],
    ]);
  });
});

test("keeps 03, 25 and 04 lines on enemies inside the window as lifecycle", () => {
  const combatant = (kind: string, ms: number, id: string) =>
    `${kind}|${at(ms)}|${id}|Add|00|64|0000|00|W|0|0|100|100|0|0|||1.0|2.0|3.0|0.5|c`;
  const [w] = run(
    combat(1000, true),
    combatant("03", 2000, "40000002"),
    combatant("03", 2100, "10000001"), // a player: dropped
    `25|${at(3000)}|40000002|Add|10000001|P|c`,
    combatant("04", 4000, "40000002"),
    combat(5000, false),
    `25|${at(6000)}|40000003|Late|10000001|P|c`, // after the window
  );
  expect(
    w?.lifecycle.map((e) => [e.targetId, e.kind, e.timeMs - (w?.startMs ?? 0)]),
  ).toEqual([
    ["40000002", "add", 1000],
    ["40000002", "death", 2000],
    ["40000002", "remove", 3000],
  ]);
});

test("player pets (40 ids whose 03 names an owner) are left out of toggles and lifecycle", () => {
  const [w] = run(
    `03|${at(500)}|40000009|Carbuncle|00|64|10000001|00|W|0|0|100|100|0|0|||1.0|2.0|3.0|0.5|c`,
    combat(1000, true),
    toggle(2000, "40000009", "01"),
    `04|${at(3000)}|40000009|Carbuncle|00|64|10000001|00|W|0|0|100|100|0|0|||1.0|2.0|3.0|0.5|c`,
    toggle(3500, "40000001", "00"),
    combat(5000, false),
  );
  expect(w?.toggles.map((t) => t.targetId)).toEqual(["40000001"]);
  expect(w?.lifecycle).toEqual([]);
});

describe("downtimeSpans", () => {
  test("is the time no hit enemy can be targeted", () => {
    // Boss leaves at 66 s; adds that first show up targetable at 93 s were not targetable before.
    const toggles = [
      T("40000001", 66000, false),
      T("40000002", 93000, true),
      T("40000003", 93000, true),
      T("40000099", 70000, true), // a pet or an enemy nobody hit: ignored
      T("40000002", 120000, false),
      T("40000003", 125000, false),
      T("40000001", 150000, true),
    ];
    expect(
      spans(toggles, ["40000001", "40000002", "40000003"], 0, 180000),
    ).toEqual([
      [66000, 93000],
      [125000, 150000],
    ]);
  });

  test("runs to the window end, starts at the window start, and needs enemies", () => {
    expect(
      spans([T("40000001", 60000, false)], ["40000001"], 0, 70000),
    ).toEqual([[60000, 70000]]);
    expect(spans([T("40000001", 5000, true)], ["40000001"], 0, 9000)).toEqual([
      [0, 5000],
    ]);
    expect(spans([T("40000001", 60000, false)], [], 0, 70000)).toEqual([]);
    // A toggle stamped in the end grace is clamped to the end.
    expect(
      spans([T("40000001", 70300, false)], ["40000001"], 0, 70000),
    ).toEqual([]);
  });
});

describe("downtimeSpans with enemy lifecycle (03 appears, 25 dies, 04 removed)", () => {
  // Modelled on a real Seiryu pull, offsets in ms: the boss hides at 66.0 s and comes back at 186.3 s; two adds
  // appear at 88.9 s, become targetable at 93.1 s and die at 152.3 and 153.5 s (removed 7.5 s later); four
  // other adds appear at 71.6 s, are never hit and never toggled. Players hit nothing from 149.5 to 192 s.
  const BOSS = "4000ABBA";
  const MUD = ["4000AE57", "4000AE59"];
  const SNAKE = "4000ADAC";
  const toggles = [
    T(BOSS, 66000, false),
    T(MUD[0] as string, 93100, true),
    T(MUD[1] as string, 93100, true),
    T(BOSS, 186300, true),
  ];
  const lifecycle = [
    E(SNAKE, 71600, "add"),
    E(MUD[0] as string, 88900, "add"),
    E(MUD[1] as string, 88900, "add"),
    E(MUD[1] as string, 152300, "death"),
    E(MUD[0] as string, 153500, "death"),
    E(MUD[1] as string, 159800, "remove"),
    E(MUD[0] as string, 161000, "remove"),
    E(SNAKE, 186200, "remove"),
  ];

  test("青龍 pull 9: the 雲蒸龍變 phase is proven downtime once both hit adds are dead", () => {
    expect(
      downtimeSpans(toggles, lifecycle, [BOSS, ...MUD], 0, 649500),
    ).toEqual([
      { fromMs: 66000, toMs: 93100, proven: true, open: [] },
      { fromMs: 153500, toMs: 186300, proven: true, open: [] },
    ]);
  });

  test("a never-hit enemy that could be targeted inside a span makes it likely, not proven", () => {
    const doll = "4000B001";
    const withDoll = [
      ...toggles,
      { ...T(doll, 160000, true), targetName: "后型自走人偶" },
      T(doll, 170000, false),
    ].sort((a, b) => a.timeMs - b.timeMs);
    expect(
      downtimeSpans(withDoll, lifecycle, [BOSS, ...MUD], 0, 649500),
    ).toEqual([
      { fromMs: 66000, toMs: 93100, proven: true, open: [] },
      {
        fromMs: 153500,
        toMs: 186300,
        proven: false,
        open: ["后型自走人偶"],
      },
    ]);
  });

  test("a removal followed by a re-add of the same id is ignored (mass despawn)", () => {
    expect(
      spans([], ["40000001"], 0, 100000, [
        E("40000001", 50000, "remove"),
        E("40000001", 52000, "add"),
      ]),
    ).toEqual([]);
    // Without a re-add the removal ends the enemy.
    expect(
      spans([], ["40000001"], 0, 100000, [E("40000001", 50000, "remove")]),
    ).toEqual([[50000, 100000]]);
  });

  test("events in the same ms are applied together: a death and a new target at once leave no span", () => {
    expect(
      spans([T("40000002", 40000, true)], ["40000001", "40000002"], 0, 60000, [
        E("40000002", 10000, "add"),
        E("40000001", 40000, "death"),
      ]),
    ).toEqual([]);
  });

  test("an enemy that first appears inside the window was absent before it", () => {
    expect(
      spans([], ["40000001"], 0, 60000, [E("40000001", 5000, "add")]),
    ).toEqual([[0, 5000]]);
  });
});

test("34 lines decode as targetable; other layouts stay raw with invalid-fields", () => {
  const items = [
    ...decodeActEvents([
      encoder.encode(
        `${toggle(0, "40001053", "01")}\n${toggle(0, "4000105G", "00")}\n${toggle(0, "40001053", "02")}\n`,
      ),
    ]),
  ];
  expect(items[0]).toEqual({
    type: "event",
    event: {
      type: "targetable",
      lineNumber: 1,
      byteOffset: 0,
      timestamp: at(0),
      sourceId: "40001053",
      sourceName: "N",
      targetId: "40001053",
      targetName: "Boss",
      targetable: true,
      checksum: "c",
    },
  });
  expect(
    items
      .slice(1)
      .map((i) => (i.type === "event" ? i.event.type : i.diagnostic.code)),
  ).toEqual(["raw", "invalid-fields", "raw", "invalid-fields"]);
});
