import { expect, test } from "vitest";
import { DEATH_GRACE_MS, playerDeaths } from "./deaths";
import { decodeActEvents } from "./events";

const encoder = new TextEncoder();
const bytes = (...lines: string[]) =>
  encoder.encode(lines.map((l) => `${l}\n`).join(""));
const decode = (...lines: string[]) => [...decodeActEvents([bytes(...lines)])];
const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
const death = (ms: number, target = "10000001", source = "40000001") =>
  `25|${at(ms)}|${target}|Tini|${source}|Boss|c`;
const deaths = (...lines: string[]) => [
  ...playerDeaths(decodeActEvents([bytes(...lines)])),
];

test("a 25 line becomes a death event with the documented fields", () => {
  const items = decode(death(1000));
  expect(items).toEqual([
    {
      type: "event",
      event: {
        type: "death",
        lineNumber: 1,
        byteOffset: 0,
        timestamp: at(1000),
        targetId: "10000001",
        targetName: "Tini",
        sourceId: "40000001",
        sourceName: "Boss",
        checksum: "c",
      },
    },
  ]);
  expect(Object.isFrozen(items[0]?.type === "event" && items[0].event)).toBe(
    true,
  );
});

test("a 25 line that does not fit the layout stays raw with invalid-fields", () => {
  for (const line of [
    `25|${at(0)}|10000001|Tini|40000001|Boss`,
    `25|${at(0)}|10000001|Tini|40000001|Boss|c|x`,
    `25|${at(0)}|1000000G|Tini|40000001|Boss|c`,
    `25|${at(0)}|10000001|Tini||Boss|c`,
  ]) {
    const items = decode(line);
    expect(items[0]).toMatchObject({ type: "event", event: { type: "raw" } });
    expect(items[1]).toEqual({
      type: "diagnostic",
      diagnostic: { lineNumber: 1, byteOffset: 0, code: "invalid-fields" },
    });
  }
});

test("a player death inside a window belongs to it", () => {
  expect(deaths(start(0), death(4000), end(9000))).toEqual([
    {
      windowId: 1,
      player: "10000001",
      timeMs: Date.parse(at(4000)),
      lineNumber: 2,
      sourceId: "40000001",
      sourceName: "Boss",
      afterEnd: false,
    },
  ]);
});

test("deaths of non-players are skipped and player ids are uppercased", () => {
  const rows = deaths(
    start(0),
    death(1000, "40000001", "10000001"),
    death(2000, "10abcdef", "E0000000"),
    death(3000, "10abc"),
    end(9000),
  );
  expect(rows.map((r) => [r.player, r.sourceId])).toEqual([
    ["10ABCDEF", "E0000000"],
  ]);
  expect(rows[0]?.windowId).toBe(1);
});

test("a death up to the grace after a window's end belongs to it, marked afterEnd", () => {
  const rows = deaths(
    start(0),
    end(9000),
    death(9000 + DEATH_GRACE_MS),
    death(9001 + DEATH_GRACE_MS, "10000002"),
  );
  expect(rows.map((r) => [r.player, r.windowId, r.afterEnd])).toEqual([
    ["10000001", 1, true],
    ["10000002", undefined, false],
  ]);
});

test("a death after the end belongs to the next window once it has opened", () => {
  const rows = deaths(start(0), end(9000), start(9100), death(9500));
  expect(rows.map((r) => [r.windowId, r.afterEnd])).toEqual([[3, false]]);
});

test("deaths before any window, or after an unterminated or zone-changed end, follow the rules", () => {
  expect(deaths(death(0))[0]?.windowId).toBeUndefined();
  // A zone change ends the window like a 260 does.
  const zone = deaths(
    `01|${at(0)}|31F|Zone|c`,
    start(0),
    `01|${at(5000)}|320|Other|c`,
    death(6000),
  );
  expect(zone.map((r) => [r.windowId, r.afterEnd])).toEqual([[2, true]]);
  // The window is still open at the death, so it is inside it.
  expect(deaths(start(0), death(1000))[0]?.windowId).toBe(1);
});

test("the grace counts from the end line's timestamp, also when the death is stamped earlier", () => {
  const rows = deaths(start(0), end(9000), death(8000));
  expect(rows.map((r) => [r.windowId, r.afterEnd])).toEqual([[1, true]]);
});

test("rows are frozen", () => {
  const [row] = deaths(start(0), death(1000), end(2000));
  expect(Object.isFrozen(row)).toBe(true);
});
