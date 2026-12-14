import { expect, test } from "vitest";
import { decodeActEvents } from "./events";
import { playerNames } from "./names";

const encoder = new TextEncoder();
const combatant = (id: string, name: string, job = "18") =>
  `03|2026-12-13T12:00:00.0000000+08:00|${id}|${name}|${job}|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c`;
const run = (...lines: string[]) => [
  ...playerNames(
    decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]),
  ),
];

test("player names come from 03 lines, once per change; others are skipped", () => {
  expect(
    run(
      combatant("10000001", "甲"),
      combatant("10000001", "甲"),
      combatant("40000001", "Boss", "0"),
      combatant("1000000a", ""),
      combatant("1000000A", "乙"),
      combatant("10000001", "丙"),
    ),
  ).toEqual([
    { id: "10000001", name: "甲", lineNumber: 1 },
    { id: "1000000A", name: "乙", lineNumber: 5 },
    { id: "10000001", name: "丙", lineNumber: 6 },
  ]);
});
