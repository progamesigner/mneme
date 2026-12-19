import { expect, test } from "vitest";
import { streamOf } from "./test-log";

const combatant = (id: string, owner: string, nameId: string, name = "N") =>
  `03|2026-12-13T12:00:00.0000000+08:00|${id}|${name}|00|64|${owner}|FBF|World|${nameId}|952|100|100|10000|10000|||1.5|2.5|3.5|0.5|c`;
const run = (...lines: string[]) => streamOf("owner", lines);

test("an NPC's owner comes from 03 lines, once per change, with whether its name is from the game", () => {
  expect(
    run(
      combatant("4000000a", "10000001", "0"),
      combatant("4000000A", "10000001", "0", "Other"),
      combatant("40000002", "10000002", "1398"),
      combatant("40000002", "10000002", "1398"),
      combatant("40000003", "0000", "0"),
      combatant("40000002", "10000002", ""),
      combatant("4000000A", "0000", "1234"),
      combatant("4000000A", "10000002", "1234"),
    ),
  ).toEqual([
    { id: "4000000A", owner: "10000001", custom: true, lineNumber: 1 },
    { id: "40000002", owner: "10000002", custom: false, lineNumber: 3 },
    // A BNpcNameID that cannot be read does not prove a name from the game.
    { id: "40000002", owner: "10000002", custom: true, lineNumber: 6 },
    // A reused id that no player owns any more.
    { id: "4000000A", owner: undefined, custom: false, lineNumber: 7 },
    { id: "4000000A", owner: "10000002", custom: false, lineNumber: 8 },
  ]);
});

test("players, NPCs no player owns and owners that are not players give nothing", () => {
  expect(
    run(
      combatant("10000001", "10000002", "0"),
      combatant("40000001", "0000", "0"),
      combatant("40000001", "", "0"),
      combatant("40000004", "40000001", "0"),
    ),
  ).toEqual([]);
});
