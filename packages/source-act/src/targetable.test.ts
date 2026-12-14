import { describe, expect, test } from "vitest";
import { decodeActEvents } from "./events";
import { downtimeSpans, type TargetToggle, targetability } from "./targetable";

const encoder = new TextEncoder();
const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const combat = (ms: number, on: boolean) => `260|${at(ms)}|${+on}|${+on}|1|1|c`;
const toggle = (ms: number, id: string, flag: string) =>
  `34|${at(ms)}|${id}|N|${id}|Boss|${flag}|c`;
const run = (...lines: string[]) => [
  ...targetability(
    decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]),
  ),
];
const T = (targetId: string, timeMs: number, targetable: boolean) =>
  ({ targetId, timeMs, targetable }) as TargetToggle;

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
      downtimeSpans(toggles, ["40000001", "40000002", "40000003"], 0, 180000),
    ).toEqual([
      [66000, 93000],
      [125000, 150000],
    ]);
  });

  test("runs to the window end, starts at the window start, and needs enemies", () => {
    expect(
      downtimeSpans([T("40000001", 60000, false)], ["40000001"], 0, 70000),
    ).toEqual([[60000, 70000]]);
    expect(
      downtimeSpans([T("40000001", 5000, true)], ["40000001"], 0, 9000),
    ).toEqual([[0, 5000]]);
    expect(downtimeSpans([T("40000001", 60000, false)], [], 0, 70000)).toEqual(
      [],
    );
    // A toggle stamped in the end grace is clamped to the end.
    expect(
      downtimeSpans([T("40000001", 70300, false)], ["40000001"], 0, 70000),
    ).toEqual([]);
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
