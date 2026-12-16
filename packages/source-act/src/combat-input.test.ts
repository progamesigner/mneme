import { type ActorId, summarizeWindows } from "@review/combat";
import { expect, test } from "vitest";
import type { AttributedItem } from "./attribution";
import { combatInput } from "./combat-input";
import type { ActionEffect, Effect } from "./events";

const T = (s: number) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.5000000+08:00`;
const mark = (n: number, s: number) => ({
  lineNumber: n,
  byteOffset: 0,
  timestamp: T(s),
});
const dmg = (n: number): Effect => ({
  kind: "damage",
  outcome: "damage",
  flags: "3",
  value: "0",
  damage: n,
  critical: false,
  directHit: false,
});
const hit = (
  line: number,
  sec: number,
  source: string,
  target: string,
  amount: number,
  owner?: string,
  window = 1,
): AttributedItem => ({
  type: "action-effect",
  window: window === 0 ? undefined : mark(window, 0),
  event: {
    type: "action-effect",
    aoe: false,
    lineNumber: line,
    byteOffset: 0,
    timestamp: T(sec),
    sourceId: source,
    sourceName: "s",
    actionId: 1,
    actionName: "a",
    targetId: target,
    targetName: "t",
    targetHp: undefined,
    targetMaxHp: undefined,
    sourceMp: undefined,
    sequence: "0",
    targetIndex: 0,
    targetCount: 1,
    ownerId: owner,
    effects: [dmg(amount)],
    checksum: "c",
  } satisfies ActionEffect,
});
const closed = (end: number | undefined): AttributedItem => ({
  type: "encounter",
  encounter: {
    zone: undefined,
    start: mark(1, 0),
    end: end === undefined ? undefined : mark(99, end),
    endReason: end === undefined ? "unterminated" : "combat-ended",
  },
});

test("a window with two players and a pet yields rows with the pet under its owner", () => {
  const stream = [
    hit(2, 1, "10000001", "40000001", 600),
    hit(3, 2, "10000002", "40000001", 300),
    hit(4, 3, "40000009", "40000001", 400, "10000002"), // pet of player 2
    hit(5, 4, "10000001", "10000002", 999), // friendly fire
    hit(6, 5, "40000001", "10000001", 999), // enemy hits player
    hit(7, 6, "10000001", "40000001", 50, undefined, 0), // outside any window
    closed(10),
  ];
  const [r] = [
    ...summarizeWindows(
      [...combatInput(stream)].filter((i) => i.type !== "diagnostic"),
    ),
  ];
  if (r?.skills.status !== "summary") throw Error(JSON.stringify(r));
  expect(r.startMs).toBe(Date.UTC(2026, 11, 13, 4, 0, 0, 500));
  expect((r.endMs ?? Number.NaN) - r.startMs).toBe(10_000);
  expect(r.skills.summary.rows).toEqual([
    { actor: 0x10000002 as ActorId, damage: 700, dps: 70 },
    { actor: 0x10000001 as ActorId, damage: 600, dps: 60 },
  ]);
});

test("a window with no damage rows is carried through as a window", () => {
  const out = [
    ...summarizeWindows(
      [...combatInput([closed(5)])].filter((i) => i.type !== "diagnostic"),
    ),
  ];
  expect(out.map((r) => r.skills.status)).toEqual(["no-skill-data"]);
});

test("a row whose timestamp cannot be converted is reported, not dropped silently", () => {
  const bad = hit(2, 1, "10000001", "40000001", 5);
  const broken = {
    ...bad,
    event: { ...(bad as { event: ActionEffect }).event, timestamp: "nope" },
  } as AttributedItem;
  const out = [...combatInput([broken, closed(5)])];
  expect(out.filter((i) => i.type === "diagnostic")).toEqual([
    { type: "diagnostic", code: "invalid-timestamp", lineNumber: 2 },
  ]);
});

test("a row after the end line is not credited; one before it stamped 400 ms late is", () => {
  const late = (line: number, ms: number, window: number): AttributedItem => {
    const item = hit(line, 10, "10000001", "40000001", 100, undefined, window);
    if (item.type !== "action-effect") throw Error();
    return {
      ...item,
      event: {
        ...item.event,
        timestamp: `2026-12-13T12:00:10.${String(ms).padStart(3, "0")}0000+08:00`,
      },
    };
  };
  const stream = [
    late(2, 900, 1), // stamped 10.900, the end is 10.500 at line 99: 400 ms late, tolerated
    late(100, 600, 0), // line after the end, 100 ms late: outside any window
    closed(10),
  ];
  const [r] = [
    ...summarizeWindows(
      [...combatInput(stream)].filter((i) => i.type !== "diagnostic"),
    ),
  ];
  if (r?.skills.status !== "summary") throw Error(JSON.stringify(r));
  expect(r.skills.summary.damage).toBe(100);
});
