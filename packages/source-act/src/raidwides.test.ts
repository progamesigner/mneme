import { expect, test } from "vitest";
import { windowsOf } from "./test-log";

const at = (ms: number) =>
  new Date(Date.parse("2026-12-13T12:00:00+08:00") + ms)
    .toISOString()
    .replace("Z", "0000+00:00");
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
// An enemy (or other source) action line on target with one damage effect, sequence seq and the target's HP.
const hit = (
  ms: number,
  source: string,
  target: string,
  amount: number,
  seq: string,
  action = "9D",
  owner = "",
) => {
  const tail = Array<string>(30).fill("0");
  tail[0] = "50000";
  tail[1] = "100000";
  tail[20] = seq;
  tail[22] = "1";
  tail[23] = owner;
  const pairs = ["3", `${amount.toString(16)}0000`, ...Array(14).fill("0")];
  return `22|${at(ms)}|${source}|S|${action}|Raid|${target}|T|${[...pairs, ...tail].join("|")}|c`;
};
const add = (
  ms: number,
  effect: string,
  name: string,
  source: string,
  target: string,
  duration = "10.00",
) =>
  `26|${at(ms)}|${effect}|${name}|${duration}|${source}|S|${target}|P|00|1|1|c`;
const remove = (ms: number, effect: string, source: string, target: string) =>
  `30|${at(ms)}|${effect}|E|0.00|${source}|S|${target}|P|00|1|1|c`;
const run = (...lines: string[]) => windowsOf("raidwides", lines);

const BOSS = "40000001";
const [P1, P2, P3, PLD, SGE] = [
  "10000001",
  "10000002",
  "10000003",
  "10000004",
  "10000005",
];

test("an enemy action hitting 3+ players lists each target's damage, HP and mitigation, and the enemy's debuffs", () => {
  const [out] = run(
    start(0),
    add(100, "A3A", "Kerachole", SGE, P1),
    add(100, "A3A", "Kerachole", SGE, P2),
    remove(500, "A3A", SGE, P2), // ends early: from the same source
    remove(500, "A3A", P3, P1), // another source: ignored
    add(100, "4A9", "Reprisal", PLD, BOSS),
    add(100, "4B3", "Addle", BOSS, BOSS), // not applied by a player: ignored
    hit(1000, BOSS, P1, 1000, "AA"),
    hit(1000, BOSS, P2, 2000, "AA"),
    hit(1000, BOSS, P3, 3000, "AA"),
    hit(1000, BOSS, P3, 500, "AA"), // the same target again in the cast: summed
    hit(2000, BOSS, P1, 1000, "BB"), // two targets only: not listed
    hit(2000, BOSS, P2, 1000, "BB"),
    hit(3000, "40000002", P1, 1000, "CC", "9D", PLD), // a player's pet: not an enemy
    hit(3000, "40000002", P2, 1000, "CC", "9D", PLD),
    hit(3000, "40000002", P3, 1000, "CC", "9D", PLD),
    end(9000),
  );
  expect(out?.hits).toEqual([
    {
      timeMs: Date.parse("2026-12-13T12:00:01+08:00"),
      lineNumber: 8,
      sourceId: BOSS,
      actionId: 0x9d,
      actionName: "Raid",
      targets: [
        {
          actor: P1,
          damage: 1000,
          hp: 50000,
          maxHp: 100000,
          mitigation: [0xa3a],
        },
        { actor: P2, damage: 2000, hp: 50000, maxHp: 100000, mitigation: [] },
        { actor: P3, damage: 3500, hp: 50000, maxHp: 100000, mitigation: [] },
      ],
      enemy: [0x4a9],
    },
  ]);
  expect(out?.statuses).toEqual([
    { id: 0x4a9, kind: "d", name: "Reprisal" },
    { id: 0xa3a, kind: "t", name: "Kerachole" },
  ]);
});

test("hits outside the window and expired statuses do not count", () => {
  const out = run(
    hit(0, BOSS, P1, 1000, "AA"),
    hit(0, BOSS, P2, 1000, "AA"),
    hit(0, BOSS, P3, 1000, "AA"),
    start(100),
    add(200, "A3A", "Kerachole", SGE, P1, "1.00"),
    hit(5000, BOSS, P1, 1000, "DD"),
    hit(5000, BOSS, P2, 1000, "DD"),
    hit(5000, BOSS, P3, 1000, "DD"),
    end(9000),
  );
  expect(out).toHaveLength(1);
  expect(out[0]?.hits.map((h) => h.targets.map((t) => t.mitigation))).toEqual([
    [[], [], []],
  ]);
  expect(out[0]?.statuses).toEqual([]);
});

test("a status refreshed between a cast's lines still counts at its first stamp; Fey Illumination is mitigation", () => {
  const [out] = run(
    start(0),
    add(1000, "A3A", "Kerachole", SGE, P2, "20.00"),
    add(1000, "13D", "Fey Illumination", "40000009", P3, "20.00"),
    hit(3000, BOSS, P1, 1000, "AA"),
    add(3100, "A3A", "Kerachole", SGE, P2, "20.00"), // refresh
    hit(3200, BOSS, P2, 1000, "AA"),
    hit(3200, BOSS, P3, 1000, "AA"),
    end(9000),
  );
  expect(out?.hits[0]?.targets.map((t) => t.mitigation)).toEqual([
    [],
    [0xa3a],
    [0x13d],
  ]);
});

test("each line must be stamped in the window: late lines of a cast are left out", () => {
  const out = run(
    start(0),
    hit(10400, BOSS, P1, 1000, "AA"),
    hit(10600, BOSS, P2, 1000, "AA"),
    hit(10600, BOSS, P3, 1000, "AA"),
    end(10000), // back-dated: stamped before the lines above
  );
  expect(out[0]?.hits).toEqual([]);
});

test("a cast whose first line is before the window start keeps its later lines", () => {
  const [out] = run(
    start(1000),
    hit(900, BOSS, P1, 1000, "AA"), // in the window by line, stamped before its start
    hit(1100, BOSS, P1, 1000, "AA"),
    hit(1100, BOSS, P2, 1000, "AA"),
    hit(1100, BOSS, P3, 1000, "AA"),
    end(10000),
  );
  expect(
    out?.hits.map((h) => [h.lineNumber, h.targets.map((t) => t.damage)]),
  ).toEqual([[3, [1000, 1000, 1000]]]);
});
