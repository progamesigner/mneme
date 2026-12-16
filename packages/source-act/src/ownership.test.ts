import { expect, test } from "vitest";
import type { AttributedItem } from "./attribution";
import type { ActionEffect, Effect } from "./events";
import { playerDamage } from "./ownership";

const damage = (
  value: number,
  outcome: "damage" | "blocked" | "parried" = "damage",
): Effect => ({
  kind: "damage",
  outcome,
  flags: "3",
  value: "0",
  damage: value,
  critical: false,
  directHit: false,
});
const hit = (
  n: number,
  sourceId: string,
  targetId: string,
  effects: Effect[],
  ownerId?: string,
  window = 1,
): AttributedItem => ({
  type: "action-effect",
  window:
    window === 0
      ? undefined
      : { lineNumber: window, byteOffset: 0, timestamp: "t" },
  event: {
    type: "action-effect",
    aoe: false,
    lineNumber: n,
    byteOffset: n * 10,
    timestamp: `2026-12-13T12:00:${String(n).padStart(2, "0")}+08:00`,
    sourceId,
    sourceName: "s",
    actionId: 7,
    actionName: "a",
    targetId,
    targetName: "t",
    targetHp: undefined,
    targetMaxHp: undefined,
    sourceMp: undefined,
    sequence: "0",
    targetIndex: 0,
    targetCount: 1,
    ownerId,
    effects,
    checksum: "c",
  } satisfies ActionEffect,
});

const rows = (items: AttributedItem[]) =>
  [...playerDamage(items)].map((r) => [
    r.lineNumber,
    r.player,
    r.viaOwner,
    r.amount,
  ]);

test("a player hitting an enemy is credited to that player", () => {
  expect(rows([hit(1, "10FF0001", "40000001", [damage(100)])])).toEqual([
    [1, "10FF0001", false, 100],
  ]);
});

test("a pet's damage is credited to its player owner", () => {
  expect(
    rows([hit(1, "40000002", "40000001", [damage(50)], "10FF0001")]),
  ).toEqual([[1, "10FF0001", true, 50]]);
});

test("ids are compared as 8-digit uppercase hex", () => {
  expect(rows([hit(1, "10ff0001", "40000001", [damage(5)])])).toEqual([
    [1, "10FF0001", false, 5],
  ]);
  expect(
    rows([hit(1, "40000002", "40000001", [damage(5)], "10ff0001")]),
  ).toEqual([[1, "10FF0001", true, 5]]);
});

test("damage to a player id is friendly fire and is not outgoing damage", () => {
  expect(rows([hit(1, "10FF0001", "10FF0002", [damage(9)])])).toEqual([]);
  expect(rows([hit(1, "10FF0001", "10FF0001", [damage(9)])])).toEqual([]);
  expect(
    rows([hit(1, "40000002", "10FF0002", [damage(9)], "10FF0001")]),
  ).toEqual([]);
});

test("enemy damage, unowned NPCs and owners that are not players are not credited", () => {
  expect(rows([hit(1, "40000001", "10FF0001", [damage(9)])])).toEqual([]);
  expect(rows([hit(1, "40000002", "40000003", [damage(9)])])).toEqual([]);
  expect(
    rows([hit(1, "40000002", "40000003", [damage(9)], "40000001")]),
  ).toEqual([]);
});

test("each damage effect is one row; blocked and parried count; other and figureless effects do not", () => {
  const none: Effect = { ...damage(1), damage: undefined } as Effect;
  const other: Effect = { kind: "other", flags: "4", value: "9" };
  const out = [
    ...playerDamage([
      hit(1, "10FF0001", "40000001", [
        damage(10),
        damage(20, "blocked"),
        other,
        none,
        damage(30, "parried"),
      ]),
    ]),
  ];
  expect(out.map((r) => [r.outcome, r.amount])).toEqual([
    ["damage", 10],
    ["blocked", 20],
    ["parried", 30],
  ]);
});

test("rows keep the window and time of the hit; windows and diagnostics pass through nothing", () => {
  const out = [
    ...playerDamage([
      hit(5, "10FF0001", "40000001", [damage(1)], undefined, 0),
      hit(6, "10FF0001", "40000001", [damage(1)], undefined, 3),
      {
        type: "diagnostic",
        diagnostic: { code: "unknown-zone", lineNumber: 1, byteOffset: 0 },
      } as AttributedItem,
    ]),
  ];
  expect(out.map((r) => r.window?.lineNumber)).toEqual([undefined, 3]);
  expect(out[1]?.timestamp).toBe("2026-12-13T12:00:06+08:00");
  expect(out.every((r) => Object.isFrozen(r))).toBe(true);
});
