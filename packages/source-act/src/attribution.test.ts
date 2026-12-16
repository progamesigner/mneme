import { expect, test } from "vitest";
import { attributeActionEffects } from "./attribution";
import { windowEncounters } from "./encounters";
import type { ActEventItem } from "./events";

const src = (n: number) => ({
  lineNumber: n,
  byteOffset: n * 100,
  timestamp: `2026-12-13T12:00:${String(n).padStart(2, "0")}.5+08:00`,
});
const zone = (n: number, id: number): ActEventItem => ({
  type: "event",
  event: {
    type: "change-zone",
    ...src(n),
    zoneId: id,
    zoneName: "z",
    checksum: "c",
  },
});
const combat = (n: number, on: boolean): ActEventItem => ({
  type: "event",
  event: {
    type: "in-combat",
    ...src(n),
    inActCombat: on,
    inGameCombat: on,
    actChanged: false,
    gameChanged: true,
    checksum: "c",
  },
});
const hit = (n: number): ActEventItem => ({
  type: "event",
  event: {
    type: "action-effect",
    aoe: false,
    ...src(n),
    sourceId: "1",
    sourceName: "s",
    actionId: 7,
    actionName: "a",
    targetId: "2",
    targetName: "t",
    targetHp: undefined,
    targetMaxHp: undefined,
    sourceMp: undefined,
    sequence: "0",
    targetIndex: 0,
    targetCount: 1,
    ownerId: undefined,
    effects: [],
    checksum: "c",
  },
});
const raw = (n: number): ActEventItem => ({
  type: "event",
  event: { type: "raw", record: { ...src(n), kind: "00", fields: [] } },
});

const input = [
  hit(1),
  zone(2, 10),
  hit(3),
  combat(4, true),
  hit(5),
  raw(6),
  hit(7),
  combat(8, false),
  hit(9),
  combat(10, true),
  hit(11),
  zone(12, 20),
  hit(13),
  combat(14, true),
  hit(15),
];

test("attributes each hit to the window open at its line, or to none", () => {
  const out = [...attributeActionEffects(input)];
  const hits = out.flatMap((i) =>
    i.type === "action-effect"
      ? [[i.event.lineNumber, i.window?.lineNumber]]
      : [],
  );
  expect(hits).toEqual([
    [1, undefined],
    [3, undefined],
    [5, 4],
    [7, 4],
    [9, undefined],
    [11, 10],
    [13, undefined],
    [15, 14],
  ]);
});

test("emits the same encounters and diagnostics as windowEncounters, in order", () => {
  const out = [...attributeActionEffects(input)].filter(
    (i) => i.type !== "action-effect",
  );
  expect(out).toEqual([...windowEncounters(input)]);
  expect(out.filter((i) => i.type === "encounter")).toHaveLength(3);
});

test("a hit is emitted before its window closes, one item at a time", () => {
  const seen: string[] = [];
  function* source() {
    for (const item of input) {
      seen.push(`in${item.type === "event" ? item.event.type : "d"}`);
      yield item;
    }
  }
  const it = attributeActionEffects(source());
  let first: IteratorResult<unknown>;
  do first = it.next();
  while (
    !first.done &&
    (first.value as { type: string }).type !== "action-effect"
  );
  expect(seen.length).toBeLessThan(input.length);
});

test("an unterminated window still attributes its hits", () => {
  const out = [...attributeActionEffects([combat(1, true), hit(2)])];
  expect(out.find((i) => i.type === "action-effect")).toMatchObject({
    window: { lineNumber: 1 },
  });
  expect(out.some((i) => i.type === "encounter")).toBe(true);
});

test("results are frozen", () => {
  for (const item of attributeActionEffects(input))
    expect(Object.isFrozen(item)).toBe(true);
});
