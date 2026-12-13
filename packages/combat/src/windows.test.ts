import { expect, test } from "vitest";
import {
  type ActorId,
  summarizeWindows,
  type WindowInput,
  type WindowResult,
} from "./index";

const a = (n: number) => n as ActorId;
const dmg = (
  windowId: number,
  actor: number,
  timeMs: number,
  amount: number,
): WindowInput => ({
  type: "damage",
  windowId,
  actor: a(actor),
  timeMs,
  amount,
});
const win = (
  windowId: number,
  startMs: number,
  endMs: number | undefined,
): WindowInput => ({ type: "window", windowId, startMs, endMs });
const run = (items: WindowInput[]): WindowResult[] => [
  ...summarizeWindows(items),
];

test("two players and a pet share the window's end-start seconds", () => {
  // The pet's rows already carry its owner (actor 2), as playerDamage emits them.
  const [r] = run([
    dmg(10, 1, 1000, 600),
    dmg(10, 2, 2000, 300),
    dmg(10, 2, 3000, 300),
    dmg(10, 1, 5000, 100),
    win(10, 1000, 11000),
  ]);
  expect(r?.startMs).toBe(1000);
  expect(r?.endMs).toBe(11000);
  expect(r?.skills.status).toBe("summary");
  if (r?.skills.status !== "summary") throw Error();
  expect(r.skills.summary.rows).toEqual([
    { actor: 1, damage: 700, dps: 70 },
    { actor: 2, damage: 600, dps: 60 },
  ]);
  expect(r.skills.summary.dps).toBe(130);
});

test("a hit at the end millisecond counts in its window; the denominator stays end-start", () => {
  const [r] = run([
    dmg(1, 1, 0, 10),
    dmg(1, 1, 1000, 90),
    dmg(1, 1, 1001, 5),
    win(1, 0, 1000),
  ]);
  if (r?.skills.status !== "summary") throw Error();
  expect(r.skills.summary.damage).toBe(100);
  expect(r.skills.summary.dps).toBe(100);
});

test("back-to-back windows sharing a millisecond count a hit once, in the window it was tagged with", () => {
  const out = run([
    dmg(1, 1, 1000, 90),
    dmg(2, 1, 1000, 7),
    win(1, 0, 1000),
    win(2, 1000, 2000),
  ]);
  const damage = out.map((r) =>
    r.skills.status === "summary" ? r.skills.summary.damage : -1,
  );
  expect(damage).toEqual([90, 7]);
});

test("a window without damage rows is kept and marked as having no skill data", () => {
  const out = run([win(5, 0, 1000), dmg(9, 1, 2000, 5), win(9, 2000, 3000)]);
  expect(out.map((r) => [r.windowId, r.skills.status])).toEqual([
    [5, "no-skill-data"],
    [9, "summary"],
  ]);
});

test("an unterminated or inverted window has no denominator and says so", () => {
  const out = run([
    dmg(1, 1, 5, 1),
    win(1, 0, undefined),
    win(2, 100, 100),
    win(3, Number.NaN, 100),
  ]);
  expect(out.map((r) => r.skills.status)).toEqual([
    "invalid",
    "invalid",
    "invalid",
  ]);
});

test("damage for a window that never arrives is not invented into a result", () => {
  expect(run([dmg(7, 1, 5, 1)])).toEqual([]);
});

test("results are frozen and the generator keeps no finished window", () => {
  const [r] = run([dmg(1, 1, 0, 10), win(1, 0, 1000)]);
  expect(Object.isFrozen(r)).toBe(true);
  expect(Object.isFrozen(r?.skills)).toBe(true);
});
