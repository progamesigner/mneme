import { expect, test } from "vitest";
import { castBars } from "./cast-bars";
import { decodeActEvents } from "./events";

const encoder = new TextEncoder();
const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
const bar = (ms: number, source: string, cast = "3.700", action = "ABBA") =>
  `20|${at(ms)}|${source}|Boss|${action}|大技|1006686c|T|${cast}|100.18|93.55|0.00|3.14|c`;
const decode = (...lines: string[]) =>
  decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]);

test("20 lines decode as cast-start; other layouts stay raw with invalid-fields", () => {
  const items = [
    ...decode(
      bar(0, "40001053"),
      bar(0, "4000105G"),
      bar(0, "40001053", "NaN"),
    ),
  ];
  expect(items[0]).toEqual({
    type: "event",
    event: {
      type: "cast-start",
      lineNumber: 1,
      byteOffset: 0,
      timestamp: at(0),
      sourceId: "40001053",
      sourceName: "Boss",
      actionId: 0xabba,
      actionName: "大技",
      targetId: "1006686c",
      targetName: "T",
      castMs: 3700,
      checksum: "c",
    },
  });
  expect(items).toContainEqual({
    type: "diagnostic",
    diagnostic: {
      lineNumber: 2,
      byteOffset: expect.any(Number),
      code: "invalid-fields",
    },
  });
  expect(items.at(-1)).toMatchObject({ event: { castMs: undefined } });
});

test("cast bars are listed per window, inside it by line and stamped up to end + 500 ms", () => {
  const windows = [
    ...castBars(
      decode(
        bar(500, "40000001"),
        start(1000),
        bar(900, "40000001"),
        bar(2000, "40000001", "0.000"),
        bar(2100, "10000001", "2.500", "1D"),
        bar(5500, "40000001"),
        bar(5501, "40000001"),
        end(5000),
        bar(5200, "40000001"),
      ),
    ),
  ];
  expect(windows).toHaveLength(1);
  expect(
    windows[0]?.bars.map((b) => [
      b.lineNumber,
      b.sourceId,
      b.targetId,
      b.castMs,
    ]),
  ).toEqual([
    [4, "40000001", "1006686C", 0],
    [5, "10000001", "1006686C", 2500],
    [6, "40000001", "1006686C", 3700],
  ]);
});
