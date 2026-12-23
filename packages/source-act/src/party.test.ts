import { expect, test } from "vitest";
import type { AttributedItem } from "./attribution";
import { decodeActEvents, type PartyList } from "./events";
import { summarizeWithJobs } from "./jobs";

const encoder = new TextEncoder();
const time = "2026-12-13T12:00:00.0000000+08:00";
const decode = (line: string) => [
  ...decodeActEvents([encoder.encode(`${line}\n`)]),
];

test("an 11 line becomes a party list; alliances list more ids than partyCount", () => {
  const [solo] = decode(`11|${time}|0|73d84e4b476ae8bb`);
  expect(solo).toMatchObject({
    event: { type: "party-list", partyCount: 0, ids: [] },
  });
  const [alliance] = decode(`11|${time}|8|10000001|10FF0002|1000abcd|c`);
  expect(alliance).toMatchObject({
    event: {
      type: "party-list",
      lineNumber: 1,
      timestamp: time,
      partyCount: 8,
      ids: ["10000001", "10FF0002", "1000abcd"],
      checksum: "c",
    },
  });
  expect(Object.isFrozen(alliance?.type === "event" && alliance.event)).toBe(
    true,
  );
});

test("11 lines off the layout stay raw with invalid-fields", () => {
  for (const line of [
    `11|${time}|x|10000001|c`,
    `11|${time}|2|1000000G|c`,
    `11|${time}|2||c`,
    // Only a count, no checksum.
    `11|${time}|2`,
  ]) {
    const items = decode(line);
    expect(items[0]?.type === "event" && items[0].event.type).toBe("raw");
    expect(items[1]).toMatchObject({ diagnostic: { code: "invalid-fields" } });
  }
});

const T = (s: number) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.0000000+08:00`;
const mark = (n: number, s: number) => ({
  lineNumber: n,
  byteOffset: 0,
  timestamp: T(s),
});
const party = (
  line: number,
  ids: string[],
  window?: number,
): AttributedItem => ({
  type: "party",
  window: window === undefined ? undefined : mark(window, 1),
  event: {
    type: "party-list",
    lineNumber: line,
    byteOffset: 0,
    timestamp: T(0),
    partyCount: ids.length,
    ids,
    checksum: "c",
  } satisfies PartyList,
});
const hit = (line: number, window: number, source: string): AttributedItem => ({
  type: "action-effect",
  window: mark(window, 1),
  event: {
    type: "action-effect",
    aoe: false,
    lineNumber: line,
    byteOffset: 0,
    timestamp: T(2),
    sourceId: source,
    sourceName: "s",
    actionId: 1,
    actionName: "a",
    targetId: "40000001",
    targetName: "t",
    targetHp: undefined,
    targetMaxHp: undefined,
    sourceMp: undefined,
    sequence: "0",
    targetIndex: 0,
    targetCount: 1,
    ownerId: undefined,
    effects: [
      {
        kind: "damage",
        outcome: "damage",
        flags: "3",
        value: "0",
        damage: 100,
        critical: false,
        directHit: false,
      },
    ],
    checksum: "c",
  },
});
const closed = (start: number, end: number): AttributedItem => ({
  type: "encounter",
  encounter: {
    zone: undefined,
    start: mark(start, 1),
    end: mark(end, 11),
    endReason: "combat-ended",
  },
});
const results = (items: AttributedItem[]) =>
  [...summarizeWithJobs(items)].flatMap((item) =>
    item.type === "result" ? [item.result] : [],
  );
const rowsOf = (items: AttributedItem[]) =>
  results(items).map((r) =>
    r.skills.status === "summary"
      ? r.skills.summary.rows.map((row) => [row.actor.toString(16), row.damage])
      : r.skills.status,
  );

test("party members without damage get a row with 0 damage and 0 DPS after the others", () => {
  const items: AttributedItem[] = [
    {
      type: "combatant",
      event: {
        type: "add-combatant",
        lineNumber: 1,
        byteOffset: 0,
        timestamp: T(0),
        id: "10000003",
        name: "n",
        jobId: 0x18,
        level: 100,
        ownerId: undefined,
        npcNameId: 0,
        worldId: undefined,
        checksum: "c",
      },
    },
    party(2, ["10000001", "10000003", "40000001"]),
    hit(4, 3, "10000001"),
    closed(3, 9),
  ];
  expect(rowsOf(items)).toEqual([
    [
      ["10000001", 100],
      ["10000003", 0],
    ],
  ]);
  const [r] = results(items);
  if (r?.skills.status !== "summary") throw Error();
  expect(r.skills.summary.rows[1]).toMatchObject({
    dps: 0,
    job: 0x18,
    abbreviation: "WHM",
  });
  expect(r.skills.summary.damage).toBe(100);
});

test("members are the list at the window start plus every list inside it; later lists apply later", () => {
  expect(
    rowsOf([
      party(1, ["10000001", "10000002"]),
      hit(4, 3, "10000001"),
      party(5, ["10000001", "10000004"], 3),
      party(6, ["10000001", "10000005"], 3),
      closed(3, 9),
      party(10, ["10000001", "10000006"]),
      hit(12, 11, "10000001"),
      closed(11, 13),
      hit(15, 14, "10000001"),
      closed(14, 16),
    ]),
  ).toEqual([
    [
      ["10000001", 100],
      ["10000002", 0],
      ["10000004", 0],
      ["10000005", 0],
    ],
    [
      ["10000001", 100],
      ["10000006", 0],
    ],
    [
      ["10000001", 100],
      ["10000006", 0],
    ],
  ]);
});

test("a list that changes inside a window is the list at the next window's start; each window starts afresh", () => {
  expect(
    rowsOf([
      party(1, ["10000001", "10000002"]),
      party(5, ["10000001", "10000003"], 3),
      hit(4, 3, "10000001"),
      closed(3, 9),
      hit(12, 11, "10000001"),
      party(13, ["10000001", "10000004"], 11),
      closed(11, 14),
    ]),
  ).toEqual([
    [
      ["10000001", 100],
      ["10000002", 0],
      ["10000003", 0],
    ],
    [
      ["10000001", 100],
      ["10000003", 0],
      ["10000004", 0],
    ],
  ]);
});

test("a window with members but no damage row still has no skill data", () => {
  expect(rowsOf([party(1, ["10000001"]), closed(3, 9)])).toEqual([
    "no-skill-data",
  ]);
});
