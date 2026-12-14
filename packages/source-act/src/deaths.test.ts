import { expect, test } from "vitest";
import { DEATH_GRACE_MS, playerDeaths, RECAP_LIMIT, RECAP_MS } from "./deaths";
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
      recap: [],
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

const tick = (which = "HoT", amount = "4386", hp = "64934") =>
  `24|${at(1000)}|10000001|Tini|${which}|0|${amount}|${hp}|129484|10000|10000|||1|2|3|4|10000002|Healer|FFFFFFFF|1|1|1|1|||1|2|3|4|c`;

test("a 24 line becomes a periodic event with a hex amount and the target HP", () => {
  const [item] = decode(tick());
  expect(item).toEqual({
    type: "event",
    event: {
      type: "periodic",
      lineNumber: 1,
      byteOffset: 0,
      timestamp: at(1000),
      which: "HoT",
      targetId: "10000001",
      targetName: "Tini",
      effectId: 0,
      amount: 0x4386,
      targetHp: 64934,
      targetMaxHp: 129484,
      sourceId: "10000002",
      sourceName: "Healer",
      checksum: "c",
    },
  });
  expect(decode(tick("DoT", "1A", ""))[0]).toMatchObject({
    event: { which: "DoT", amount: 26, targetHp: undefined },
  });
});

test("a 24 line that does not fit the layout stays raw with invalid-fields", () => {
  for (const line of [
    tick("Other"),
    tick("HoT", "x"),
    tick().replace("|c", ""),
    `${tick()}|x`,
  ]) {
    const items = decode(line);
    expect(items[0]).toMatchObject({ event: { type: "raw" } });
    expect(items[1]).toMatchObject({
      diagnostic: { code: "invalid-fields" },
    });
  }
});

// A 21 line on target with one effect pair; HP fields as logged.
const hitOn = (
  ms: number,
  target: string,
  pair: [string, string],
  hp = "50000",
  source = "40000001",
) => {
  const tail = Array<string>(30).fill("0");
  [tail[0], tail[1]] = [hp, "100000"];
  tail[22] = "1";
  const pairs = [...pair, ...Array<string>(14).fill("0")];
  return `21|${at(ms)}|${source}|Boss|ABD4|Strike|${target}|Tini|${[...pairs, ...tail].join("|")}|c`;
};
const dot = (ms: number, which: string, amount: number) =>
  `24|${at(ms)}|10000001|Tini|${which}|0|${amount.toString(16)}|40000|100000|10000|10000|||1|2|3|4|40000001|Boss|FFFFFFFF|1|1|1|1|||1|2|3|4|c`;

test("a death carries the hits, heals and ticks on that player in the 15 s before it", () => {
  const [row] = deaths(
    start(0),
    hitOn(1000, "10000001", ["3", "10000"]), // more than RECAP_MS before the death
    hitOn(2000, "10000001", ["3", "20000"]), // exactly RECAP_MS before: kept
    hitOn(3000, "10000002", ["3", "30000"]), // another player
    hitOn(4000, "10000001", ["1B", "1"]), // no damage or heal
    hitOn(5000, "10000001", ["3", "1000100"]), // hallowed: no figure
    hitOn(6000, "10000001", ["4", "1BE90000"], "60000", "10000002"),
    dot(7000, "HoT", 500),
    dot(8000, "DoT", 700),
    hitOn(9000, "10000001", ["3", "99990000"], "40000"),
    death(17000),
    end(20000),
  );
  expect(RECAP_MS).toBe(15000);
  expect(row?.recap).toEqual([
    {
      lineNumber: 3,
      timeMs: Date.parse(at(2000)),
      kind: "action",
      id: 0xabd4,
      name: "Strike",
      sourceId: "40000001",
      sourceName: "Boss",
      damage: 2,
      heal: 0,
      hp: 50000,
      maxHp: 100000,
    },
    {
      lineNumber: 7,
      timeMs: Date.parse(at(6000)),
      kind: "action",
      id: 0xabd4,
      name: "Strike",
      sourceId: "10000002",
      sourceName: "Boss",
      damage: 0,
      heal: 7145,
      hp: 60000,
      maxHp: 100000,
    },
    {
      lineNumber: 8,
      timeMs: Date.parse(at(7000)),
      kind: "hot",
      id: 0,
      name: "",
      sourceId: "40000001",
      sourceName: "Boss",
      damage: 0,
      heal: 500,
      hp: 40000,
      maxHp: 100000,
    },
    {
      lineNumber: 9,
      timeMs: Date.parse(at(8000)),
      kind: "dot",
      id: 0,
      name: "",
      sourceId: "40000001",
      sourceName: "Boss",
      damage: 700,
      heal: 0,
      hp: 40000,
      maxHp: 100000,
    },
    {
      lineNumber: 10,
      timeMs: Date.parse(at(9000)),
      kind: "action",
      id: 0xabd4,
      name: "Strike",
      sourceId: "40000001",
      sourceName: "Boss",
      damage: 0x9999,
      heal: 0,
      hp: 40000,
      maxHp: 100000,
    },
  ]);
  expect(Object.isFrozen(row?.recap[0])).toBe(true);
});

test("a recap keeps the latest RECAP_LIMIT entries and starts over after each death", () => {
  const hits = Array.from({ length: RECAP_LIMIT + 5 }, (_, i) =>
    hitOn(1000 + i * 100, "10000001", ["3", `${(i + 1).toString(16)}0000`]),
  );
  const rows = deaths(
    start(0),
    ...hits,
    death(10000),
    hitOn(11000, "10000001", ["3", "70000"]),
    death(12000),
  );
  expect(rows[0]?.recap.map((e) => e.damage)).toEqual(
    Array.from({ length: RECAP_LIMIT }, (_, i) => i + 6),
  );
  expect(rows[1]?.recap.map((e) => e.damage)).toEqual([7]);
});
