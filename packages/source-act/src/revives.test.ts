import { expect, test } from "vitest";
import { decodeActEvents } from "./events";
import { playerRevives } from "./revives";

const encoder = new TextEncoder();
const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
const death = (ms: number, target: string) =>
  `25|${at(ms)}|${target}|P|40000001|Boss|c`;
const status = (ms: number, effect: string, source: string, target: string) =>
  `26|${at(ms)}|${effect}|E|5.00|${source}|S|${target}|P|00|1|1|c`;
const run = (...lines: string[]) => [
  ...playerRevives(
    decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]),
  ),
];

test("a Transcendent on a player is a revive credited to the last Raise since its death", () => {
  const out = run(
    start(0),
    status(500, "94", "10000003", "10000001"), // stale: cleared by the death below
    death(1000, "10000001"),
    status(2000, "94", "10000002", "10000001"),
    status(3000, "94", "10000004", "10000001"),
    status(4000, "1A2", "E0000000", "10000001"),
    death(4500, "10000005"),
    status(5000, "1A2", "E0000000", "10000005"), // no raise: undefined raiser
    status(5500, "1A2", "E0000000", "40000009"), // not a player
    status(5600, "2B", "E0000000", "10000005"), // other effects are ignored
    end(9000),
  );
  expect(out).toEqual([
    {
      windowId: 1,
      revives: [
        {
          player: "10000001",
          timeMs: Date.parse("2026-12-13T12:00:04+08:00"),
          raiser: "10000004",
          raiseMs: Date.parse("2026-12-13T12:00:03+08:00"),
        },
        {
          player: "10000005",
          timeMs: Date.parse("2026-12-13T12:00:05+08:00"),
          raiser: undefined,
          raiseMs: undefined,
        },
      ],
    },
  ]);
  expect(Object.isFrozen(out[0]?.revives[0])).toBe(true);
});

test("revives count by window line and a stamp in [start, end + 500 ms]; a raise is used once", () => {
  const out = run(
    status(100, "94", "10000002", "10000001"),
    status(200, "1A2", "E0000000", "10000001"), // outside any window, still uses the raise
    start(1000),
    status(1500, "1A2", "E0000000", "10000001"),
    status(3400, "1A2", "E0000000", "10000002"), // in the grace
    status(3600, "1A2", "E0000000", "10000003"), // past the grace
    end(3000),
    status(3100, "1A2", "E0000000", "10000004"), // after the end line
  );
  expect(
    out.map((w) => [w.windowId, w.revives.map((r) => [r.player, r.raiser])]),
  ).toEqual([
    [
      3,
      [
        ["10000001", undefined],
        ["10000002", undefined],
      ],
    ],
  ]);
});
