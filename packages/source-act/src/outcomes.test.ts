import { expect, test } from "vitest";
import { decodeActEvents } from "./events";
import { encounterOutcomes } from "./outcomes";

const encoder = new TextEncoder();
const at = (ms: number) =>
  `2026-12-13T12:${String(Math.floor(ms / 60000)).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const zone = (ms: number, id: string, name: string) =>
  `01|${at(ms)}|${id}|${name}|c`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
const director = (ms: number, command: string) =>
  `33|${at(ms)}|80030516|${command}|00|00|00|00|c`;
const decode = (...lines: string[]) =>
  decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]);
const run = (...lines: string[]) => [...encounterOutcomes(decode(...lines))];

test("33 lines decode as director events; other layouts stay raw with invalid-fields", () => {
  const items = [
    ...decode(
      "33|2026-12-13T12:00:00.0000000+08:00|80030516|40000003|00|01|00|00|c",
      "33|2026-12-13T12:00:00.0000000+08:00|80030516|4000000G|00|00|00|00|c",
      "33|2026-12-13T12:00:00.0000000+08:00|80030516|40000003|00|00|00|c",
    ),
  ];
  expect(items[0]).toEqual({
    type: "event",
    event: {
      type: "director",
      lineNumber: 1,
      byteOffset: 0,
      timestamp: "2026-12-13T12:00:00.0000000+08:00",
      instance: "80030516",
      command: 0x40000003,
      data: ["00", "01", "00", "00"],
      checksum: "c",
    },
  });
  const codes = items.flatMap((i) =>
    i.type === "diagnostic" ? [i.diagnostic.code] : [],
  );
  expect(codes).toEqual(["invalid-fields", "invalid-fields"]);
});

test("victory after the end is a clear; fade out or fade in is a wipe; nothing is unknown", () => {
  const outcomes = run(
    zone(0, "516", "Arena"),
    start(1000),
    end(60000),
    director(60300, "40000005"), // fade out
    director(63500, "4000000F"), // fade in
    start(70000),
    end(90000),
    director(90300, "40000003"), // victory
    start(100000),
    end(110000),
    director(113600, "4000000F"), // fade in alone
    start(120000),
    end(130000),
    director(130100, "40000002"), // victory variant
    start(140000),
    end(150000), // no signal
  );
  expect(outcomes).toEqual([
    {
      windowId: 2,
      zone: { id: 0x516, name: "Arena" },
      visit: 1,
      outcome: "wipe",
    },
    {
      windowId: 6,
      zone: { id: 0x516, name: "Arena" },
      visit: 1,
      outcome: "clear",
    },
    {
      windowId: 9,
      zone: { id: 0x516, name: "Arena" },
      visit: 1,
      outcome: "wipe",
    },
    {
      windowId: 12,
      zone: { id: 0x516, name: "Arena" },
      visit: 1,
      outcome: "clear",
    },
    {
      windowId: 15,
      zone: { id: 0x516, name: "Arena" },
      visit: 1,
      outcome: "unknown",
    },
  ]);
  expect(Object.isFrozen(outcomes[0])).toBe(true);
});

test("a signal counts only up to 10 s after the end and before the next window or zone change", () => {
  const outcomes = run(
    start(1000),
    end(10000),
    director(20001, "40000003"), // 10 001 ms late
    zone(30000, "1B0", "Field"),
    start(31000),
    end(40000),
    zone(40100, "1B0", "Field"), // re-entering ends the wait
    director(40200, "40000003"),
    start(50000),
    end(60000),
    start(60100),
    director(60200, "40000003"), // inside the next window: ignored
    end(70000),
    director(80000, "40000003"), // exactly 10 s after: counts
  );
  expect(outcomes.map((o) => [o.windowId, o.visit, o.outcome])).toEqual([
    [1, 0, "unknown"],
    [5, 4, "unknown"],
    [9, 7, "unknown"],
    [11, 7, "clear"],
  ]);
  expect(outcomes[0]?.zone).toBeUndefined();
});

test("windows cut by a zone change or left open are unknown", () => {
  const outcomes = run(
    zone(0, "516", "Arena"),
    start(1000),
    zone(2000, "1B0", "Field"),
    director(2100, "40000003"),
    start(3000),
  );
  expect(outcomes.map((o) => [o.windowId, o.visit, o.outcome])).toEqual([
    [2, 1, "unknown"],
    [5, 3, "unknown"],
  ]);
});

test("signals logged before the end 260 count, as in real logs where that 260 is back-dated", () => {
  const outcomes = run(
    start(1000),
    director(60400, "40000003"), // victory, logged before the end line
    director(60400, "40000007"),
    end(60100),
    start(70000),
    director(90300, "40000005"), // fade out one line before the end
    end(90000),
    director(93600, "4000000F"),
    zone(95000, "1B0", "Field"),
    start(96000),
    director(97000, "40000003"), // a window cut by a 01 keeps its own signals
    zone(98000, "1B0", "Field"),
  );
  expect(outcomes.map((o) => [o.windowId, o.outcome])).toEqual([
    [1, "clear"],
    [5, "wipe"],
    [10, "clear"],
  ]);
});

test("a victory anywhere in the window wins over fades", () => {
  const outcomes = run(
    start(1000),
    director(2000, "40000005"),
    director(3000, "40000003"),
    end(4000),
  );
  expect(outcomes.map((o) => o.outcome)).toEqual(["clear"]);
});

test("a window's signals do not carry over to the next window", () => {
  const outcomes = run(
    start(1000),
    director(2000, "40000003"),
    end(3000),
    start(20000),
    end(30000),
  );
  expect(outcomes.map((o) => [o.windowId, o.outcome])).toEqual([
    [1, "clear"],
    [4, "unknown"],
  ]);
});
