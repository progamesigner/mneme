import { expect, test } from "vitest";
import { windowsOf } from "./test-log";

const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
// A 21 line with up to 8 flag/value pairs; owner is field 45.
const hit = (
  ms: number,
  source: string,
  target: string,
  pairs: string[],
  owner = "",
  hp = "0",
  maxHp = "0",
) => {
  const tail = Array<string>(30).fill("0");
  tail[0] = hp;
  tail[1] = maxHp;
  tail[22] = "1";
  tail[23] = owner;
  const all = [...pairs, ...Array<string>(16 - pairs.length).fill("0")];
  return `21|${at(ms)}|${source}|S|7|A|${target}|T|${[...all, ...tail].join("|")}|c`;
};
const tick = (ms: number, which: string, target: string, amount: number) =>
  `24|${at(ms)}|${target}|T|${which}|0|${amount.toString(16)}|1|2|0|0|||1|2|3|4|10000002|S|0|1|1|1|1|||1|2|3|4|c`;
const run = (...lines: string[]) => windowsOf("healing", lines);

test("damage taken from enemies, direct heals by casters and HoT ticks per window", () => {
  const [w] = run(
    start(0),
    hit(1000, "40000001", "10000001", ["3", "10000", "5", "20000"]), // 1 + 2 taken
    hit(1100, "40000001", "10000001", ["3", "1000100"]), // hallowed: no figure
    hit(1200, "10000002", "10000001", ["3", "40000"]), // friendly fire: not taken
    hit(1300, "40000005", "10000001", ["3", "80000"], "10000002"), // a player's pet: not taken
    hit(2000, "10000002", "10000001", ["4", "1BE90000"]), // 7145 healed by 2
    hit(2100, "40000005", "40000005", ["4", "640000"], "10000002"), // pet heals itself: owner gets 100
    hit(2200, "40000001", "40000001", ["4", "640000"]), // enemy heal: nobody
    tick(3000, "DoT", "10000001", 0x30),
    tick(3100, "HoT", "10000001", 0x500),
    tick(3200, "HoT", "40000001", 0x500), // not on a player
    end(9000),
  );
  expect(w).toMatchObject({
    windowId: 1,
    startMs: Date.parse(at(0)),
    endMs: Date.parse(at(9000)),
    rows: [
      { player: "10000001", taken: 3 + 0x30, healing: 0, overheal: 0 },
      { player: "10000002", taken: 0, healing: 7145 + 100, overheal: 0 },
    ],
    hot: 0x500,
  });
  expect(Object.isFrozen(w?.rows[0])).toBe(true);
});

test("lines count by window line and only when stamped in [start, end + 500 ms]", () => {
  const windows = run(
    hit(500, "40000001", "10000001", ["3", "10000"]), // before the window
    start(1000),
    hit(900, "40000001", "10000001", ["3", "20000"]), // stamped before the start
    hit(9500, "40000001", "10000001", ["3", "40000"]), // 500 ms after the end: kept
    hit(9501, "40000001", "10000001", ["3", "80000"]), // 501 ms after: dropped
    end(9000),
    hit(9200, "40000001", "10000001", ["3", "100000"]), // after the end line
  );
  expect(windows.map((w) => w.rows)).toEqual([
    [{ player: "10000001", taken: 4, healing: 0, overheal: 0 }],
  ]);
});

test("unterminated and zero-length windows are skipped", () => {
  expect(
    run(start(0), hit(10, "40000001", "10000001", ["3", "10000"])),
  ).toEqual([]);
  expect(run(start(0), end(0))).toEqual([]);
});

test("overheal is the part of each heal above the target's missing HP before the line", () => {
  const heal = (ms: number, target: string, hp: string, max: string, n = 1) =>
    hit(
      ms,
      "10000002",
      target,
      Array(n).fill(["4", "1BE90000"]).flat(),
      "",
      hp,
      max,
    );
  const [w] = run(
    start(0),
    heal(1000, "10000001", "95000", "100000"), // 7145 into room 5000
    heal(1100, "10000001", "100000", "100000"), // all over
    heal(1200, "10000001", "50000", "100000"), // none over
    heal(1300, "10000001", "90000", "100000", 2), // two heals share room 10000
    heal(1400, "40000005", "1000", "4000"), // a pet: room 3000
    heal(1500, "10000001", "", "100000"), // HP unknown: no estimate
    heal(1600, "10000001", "120000", "100000"), // HP above max: all over
    end(9000),
  );
  expect(w?.rows).toEqual([
    {
      player: "10000002",
      taken: 0,
      healing: 7145 * 8,
      overheal: 2145 + 7145 + 0 + 4290 + 4145 + 0 + 7145,
    },
  ]);
  expect(w?.heals[0]).toEqual({
    player: "10000002",
    target: "10000001",
    actionId: 7,
    timeMs: Date.parse(at(1000)),
    pet: false,
    amount: 7145,
    overheal: 2145,
    hpKnown: true,
  });
  expect(w?.heals[5]?.hpKnown).toBe(false);
  expect(Object.isFrozen(w?.heals[0])).toBe(true);
});
