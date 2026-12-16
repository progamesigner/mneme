import { expect, test } from "vitest";
import { windowsOf } from "./test-log";

const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
const bar = (ms: number, source: string, cast = "3.000", action = "5EF8") =>
  `20|${at(ms)}|${source}|P|${action}|注藥III|40000001|B|${cast}|1|2|0|3|c`;
const cancel = (ms: number, source: string, action = "5EF8") =>
  `23|${at(ms)}|${source}|P|${action}|注藥III|Cancelled|c`;

test("a 23 line pairs with the source's last 20 line of the same action and caps the lost time at the cast time", () => {
  const [w] = windowsOf("cancels", [
    start(1000),
    bar(2000, "10000001"),
    cancel(3200, "10000001"),
    bar(4000, "10000001", "1.500"),
    cancel(7000, "10000001"),
    end(9000),
  ]);
  expect(
    w?.cancels.map((c) => [c.sourceId, c.actionId, c.timeMs, c.missedMs]),
  ).toEqual([
    ["10000001", 0x5ef8, Date.parse("2026-12-13T04:00:03.200Z"), 1200],
    ["10000001", 0x5ef8, Date.parse("2026-12-13T04:00:07.000Z"), 1500],
  ]);
});

test("a cancel without a matching bar, after another cancel, or of another action loses no time", () => {
  const [w] = windowsOf("cancels", [
    start(1000),
    cancel(2000, "10000001"),
    bar(3000, "10000001"),
    cancel(3500, "10000001"),
    cancel(3600, "10000001"),
    bar(4000, "10000002", "2.000", "0B"),
    cancel(4500, "10000002"),
    end(9000),
  ]);
  expect(w?.cancels.map((c) => c.missedMs)).toEqual([0, 500, 0, 0]);
});

test("a bar from before the window pairs; lines outside the window or stamped after end + 500 ms do not count", () => {
  const [w] = windowsOf("cancels", [
    bar(500, "10000001"),
    cancel(600, "10000001"),
    bar(800, "10000001"),
    start(1000),
    cancel(1300, "10000001"),
    bar(4000, "10000001"),
    cancel(5400, "10000001"),
    bar(4100, "10000001"),
    cancel(5600, "10000001"),
    end(5000),
    cancel(5300, "10000001"),
  ]);
  expect(w?.cancels.map((c) => [c.lineNumber, c.missedMs])).toEqual([
    [5, 500],
    [7, 1400],
  ]);
});

test("a 23 line with another layout is not a cancel", () => {
  const [w] = windowsOf("cancels", [
    start(1000),
    `23|${at(1500)}|10000001|P|5EF8|x`,
    end(3000),
  ]);
  expect(w?.cancels).toEqual([]);
});
