import { expect, test } from "vitest";
import { decodeActEvents } from "./events";
import { bossProgress } from "./progress";

const encoder = new TextEncoder();
const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
// A 21 hit with target HP fields 22/23 and owner field 45.
const hit = (
  ms: number,
  source: string,
  target: string,
  name: string,
  hp: string,
  maxHp: string,
  owner = "",
) => {
  const tail = Array<string>(30).fill("0");
  tail[0] = hp;
  tail[1] = maxHp;
  tail[22] = "1";
  tail[23] = owner;
  const pairs = ["3", "10000", ...Array<string>(14).fill("0")];
  return `21|${at(ms)}|${source}|S|7|A|${target}|${name}|${[...pairs, ...tail].join("|")}|c`;
};
const run = (...lines: string[]) => [
  ...bossProgress(
    decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]),
  ),
];

test("the enemy with the largest max HP is the main target; its last logged HP is the progress", () => {
  const [p] = run(
    start(0),
    hit(1000, "10000001", "40000010", "Boss", "1000", "1000"),
    hit(1100, "10000001", "40000020", "Add", "400", "500"),
    hit(1200, "10000002", "40000010", "Boss phase", "700", "1000"),
    hit(1300, "40000005", "40000010", "Boss", "450", "1000", "10000002"), // a player's pet
    hit(1400, "40000099", "40000010", "Boss", "1", "1000"), // an enemy's own line: ignored
    hit(1500, "10000001", "10000002", "Ally", "1", "99999"), // a player target: ignored
    hit(1600, "10000001", "40000030", "Unknown HP", "", "2000"), // HP unknown: ignored
    hit(1700, "10000001", "40000040", "Zero max", "0", "0"), // max HP 0: ignored
    end(9000),
  );
  expect(p).toEqual({
    windowId: 1,
    targetId: "40000010",
    name: "Boss", // from its first line in the window
    hp: 450,
    maxHp: 1000,
    lineNumber: 5,
    // Full before its first hit, then the last HP of each second, carried forward.
    curve: [1000, 450, 450, 450, 450, 450, 450, 450, 450],
    // Enemies hit with a known HP; the unknown-HP and zero-max targets are not among them.
    enemies: ["40000010", "40000020"],
  });
  expect(Object.isFrozen(p)).toBe(true);
});

test("ties go to the target seen first; the max HP is the one on the last line", () => {
  const [p] = run(
    start(0),
    hit(1000, "10000001", "40000020", "First", "900", "1000"),
    hit(1100, "10000001", "40000010", "Second", "800", "1000"),
    hit(1200, "10000001", "40000030", "Grows", "100", "500"),
    hit(1300, "10000001", "40000030", "Grows", "1500", "2000"),
    end(9000),
  );
  expect([p?.targetId, p?.hp, p?.maxHp]).toEqual(["40000030", 1500, 2000]);
  const [q] = run(
    start(0),
    hit(1000, "10000001", "40000020", "First", "900", "1000"),
    hit(1100, "10000001", "40000010", "Second", "800", "1000"),
    end(9000),
  );
  expect(q?.targetId).toBe("40000020");
});

test("lines count for the window open at them; windows without a target give nothing", () => {
  const out = run(
    hit(500, "10000001", "40000010", "Before", "1", "1000"),
    start(1000),
    end(2000),
    hit(2500, "10000001", "40000010", "After", "1", "1000"),
    start(3000),
    hit(3500, "10000001", "40000011", "Inside", "5", "10"),
    end(4000),
  );
  expect(out.map((p) => [p.windowId, p.name, p.hp])).toEqual([
    [5, "Inside", 5],
  ]);
});

test("a window whose only enemy line has max HP 0 gives nothing", () => {
  expect(
    run(start(0), hit(500, "10000001", "40000010", "Zero", "0", "0"), end(900)),
  ).toEqual([]);
});

test("the curve keeps lines stamped in [start, end + 500 ms]; late grace lines go to the last second", () => {
  const [p] = run(
    start(0),
    hit(500, "10000001", "40000010", "Boss", "900", "1000"),
    hit(1500, "10000001", "40000010", "Boss", "800", "1000"),
    hit(1900, "10000001", "40000010", "Boss", "700", "1000"),
    hit(3300, "10000001", "40000010", "Boss", "400", "1000"),
    hit(3600, "10000001", "40000010", "Boss", "300", "1000"), // past the grace: not on the curve
    end(3000),
  );
  expect(p?.curve).toEqual([900, 700, 400]);
  expect(p?.hp).toBe(300);
});
