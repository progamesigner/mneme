import { expect, test } from "vitest";
import { sequenceOf } from "./casts";
import { windowsOf } from "./test-log";

const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
// A 21/22 line: sequence is field 42, target index/count 43/44, owner 45.
const line = (
  ms: number,
  source: string,
  target: string,
  pairs: string[],
  { seq = "1", index = 0, count = 1, owner = "", action = "7", mp = "0" } = {},
) => {
  const tail = Array<string>(30).fill("0");
  tail[12] = mp;
  tail[20] = seq;
  tail[21] = String(index);
  tail[22] = String(count);
  tail[23] = owner;
  const all = [...pairs, ...Array<string>(16 - pairs.length).fill("0")];
  return `${count > 1 ? 22 : 21}|${at(ms)}|${source}|S|${action}|A${action}|${target}|T|${[...all, ...tail].join("|")}|c`;
};
const run = (...lines: string[]) => windowsOf("casts", lines);

test("an AoE's lines form one cast; damage counts on enemies, heals on anyone", () => {
  const aoe = { seq: "A1", count: 3, action: "1F" };
  const [w] = run(
    start(0),
    line(1000, "10000001", "40000001", ["3", "10000"], { ...aoe }),
    line(1000, "10000001", "40000002", ["3", "20000"], { ...aoe, index: 1 }),
    line(1000, "10000001", "10000002", ["3", "40000"], { ...aoe, index: 2 }), // friendly
    line(2000, "10000001", "10000002", ["4", "640000"], { seq: "A2" }),
    line(3000, "10000001", "E0000000", [], { seq: "A3", count: 0 }),
    end(9000),
  );
  expect(w?.casts).toEqual([
    {
      player: "10000001",
      pet: false,
      actionId: 0x1f,
      name: "A1F",
      timeMs: Date.parse(at(1000)),
      lineNumber: 2,
      targets: 3,
      enemies: ["40000001", "40000002"],
      damage: 3,
      heal: 0,
      combo: false,
      bonusPercent: 0,
      mp: 0,
    },
    expect.objectContaining({ lineNumber: 5, damage: 0, heal: 100 }),
    expect.objectContaining({
      lineNumber: 6,
      targets: 0,
      enemies: [],
      damage: 0,
    }),
  ]);
});

test("a pet's cast goes to its owner; enemies' casts and lines outside windows are left out", () => {
  const [w] = run(
    line(500, "10000001", "40000001", ["3", "10000"]),
    start(1000),
    line(1100, "40000009", "40000001", ["3", "10000"], { owner: "10000001" }),
    line(1200, "40000001", "10000001", ["3", "10000"]),
    end(9000),
  );
  expect(w?.casts.map((c) => [c.player, c.pet, c.lineNumber])).toEqual([
    ["10000001", true, 3],
  ]);
});

test("index > 0 joins only the same source's last cast with the same sequence", () => {
  const [w] = run(
    start(0),
    line(1000, "10000001", "40000001", ["3", "10000"], { seq: "5", count: 2 }),
    line(1000, "10000002", "40000001", ["3", "10000"], { seq: "5", count: 2 }),
    line(1000, "10000001", "40000002", ["3", "10000"], {
      seq: "5",
      index: 1,
      count: 2,
    }),
    line(1100, "10000001", "40000002", ["3", "10000"], {
      seq: "6",
      index: 1,
      count: 2,
    }), // other sequence: a new cast
    line(1200, "10000001", "40000001", ["3", "10000"], { seq: "5" }), // index 0: a new cast
    line(1300, "10000001", "40000001", ["3", "10000"], { seq: "x" }),
    line(1300, "10000001", "40000001", ["3", "10000"], {
      seq: "x",
      index: 1,
      count: 2,
    }), // no hex sequence: never joins
    end(9000),
  );
  expect(w?.casts.map((c) => [c.player, c.lineNumber, c.targets])).toEqual([
    ["10000001", 2, 2],
    ["10000002", 3, 1],
    ["10000001", 5, 1],
    ["10000001", 6, 1],
    ["10000001", 7, 1],
    ["10000001", 8, 1],
  ]);
  expect([
    sequenceOf("00017486"),
    sequenceOf("x"),
    sequenceOf("123456789"),
  ]).toEqual([0x17486, -1, -1]);
});

test("lines count by stamp in [start, end + 500 ms]; a cast keeps its first counted line's time", () => {
  const [w, second] = run(
    start(1000),
    line(900, "10000001", "40000001", ["3", "10000"], { seq: "1", count: 2 }),
    line(1000, "10000001", "40000002", ["3", "20000"], {
      seq: "1",
      index: 1,
      count: 2,
    }),
    line(5500, "10000001", "40000001", ["3", "40000"], { seq: "2" }),
    line(5501, "10000001", "40000001", ["3", "80000"], { seq: "3" }),
    end(5000),
    start(6000),
    line(6100, "10000001", "40000001", ["3", "10000"], {
      seq: "1",
      index: 1,
      count: 2,
    }), // the earlier window's cast does not carry over
    end(7000),
  );
  expect(w?.casts.map((c) => [c.timeMs - Date.parse(at(0)), c.damage])).toEqual(
    [
      [1000, 2],
      [5500, 4],
    ],
  );
  expect(second?.casts.map((c) => c.lineNumber)).toEqual([8]);
});

test("a cast is comboed when one of its lines has effect 1B with bit 0x100", () => {
  const [w] = run(
    start(0),
    // A combo starter: 1B without the bit.
    line(1000, "10000001", "40000001", ["3", "10000", "1B", "B328000"], {
      seq: "B1",
    }),
    // A combo step that landed: 11B, on the AoE's second line only.
    line(2000, "10000001", "40000001", ["3", "10000"], { seq: "B2", count: 2 }),
    line(2000, "10000001", "40000002", ["3", "10000", "11B", "B348000"], {
      seq: "B2",
      count: 2,
      index: 1,
    }),
    // A broken combo: no 1B effect at all.
    line(3000, "10000001", "40000001", ["3", "10000"], { seq: "B3" }),
    end(5000),
  );
  expect(w?.casts.map((c) => c.combo)).toEqual([false, true, false]);
});

test("a player's cast carries the caster's MP (field 34) from its first line; a pet's cast has none", () => {
  const aoe = { seq: "B1", count: 2, action: "1F" };
  const [w] = run(
    start(0),
    line(1000, "10000001", "40000001", ["3", "10000"], { ...aoe, mp: "8000" }),
    line(1000, "10000001", "40000002", ["3", "10000"], {
      ...aoe,
      index: 1,
      mp: "7000",
    }),
    line(2000, "40000009", "40000001", ["3", "10000"], {
      owner: "10000001",
      mp: "100",
    }),
    line(3000, "10000001", "40000001", ["3", "10000"], { seq: "B2", mp: "x" }),
    end(9000),
  );
  expect(w?.casts.map((c) => c.mp)).toEqual([8000, undefined, undefined]);
});

test("casts keep the first normal damage bonus byte, including zero, apart from blocked damage", () => {
  const [w] = run(
    start(0),
    line(1000, "10000001", "40000001", ["3A716003", "640000"], { seq: "1" }),
    line(2000, "10000001", "40000001", ["710003", "640000"], { seq: "2" }),
    line(3000, "10000001", "40000001", ["EC710005", "640000"], { seq: "3" }),
    line(4000, "10000001", "40000001", ["70003", "100"], { seq: "4" }),
    line(5000, "10000001", "10000002", ["7710003", "640000"], { seq: "5" }),
    line(6000, "10000001", "40000001", ["710004", "640000"], { seq: "6" }),
    end(9000),
  );
  expect(w?.casts.map((c) => c.bonusPercent)).toEqual([
    58,
    0,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});
