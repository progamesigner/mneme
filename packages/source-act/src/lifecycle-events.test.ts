import { expect, test } from "vitest";
import { decodeActEvents } from "./events";

const encoder = new TextEncoder();
const time = "2026-12-12T00:18:25.3740000+08:00";
const decode = (...lines: string[]) => [
  ...decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]),
];
const events = (...lines: string[]) =>
  decode(...lines).map((i) => (i.type === "event" ? i.event : i.diagnostic));

// 04 RemoveCombatant has the 03 layout (20 fields after the timestamp).
const combatant = (kind: string) =>
  `${kind}|${time}|4000AE59|泥之式鬼|00|64|0000|00|World|0|0|100|100|0|0|||1.0|2.0|3.0|0.5|c`;

test("a 04 line decodes like 03 as remove-combatant", () => {
  expect(events(combatant("04"))).toEqual([
    {
      type: "remove-combatant",
      lineNumber: 1,
      byteOffset: 0,
      timestamp: time,
      id: "4000AE59",
      name: "泥之式鬼",
      jobId: 0,
      level: 100,
      ownerId: undefined,
      npcNameId: 0,
      worldId: undefined,
      checksum: "c",
    },
  ]);
});

test("a 23 line decodes as cancel with the hex action id and the logged reason", () => {
  expect(events(`23|${time}|10046980|Amor|9D|大暴雪|Cancelled|c`)).toEqual([
    {
      type: "cancel",
      lineNumber: 1,
      byteOffset: 0,
      timestamp: time,
      sourceId: "10046980",
      sourceName: "Amor",
      actionId: 0x9d,
      actionName: "大暴雪",
      reason: "Cancelled",
      checksum: "c",
    },
  ]);
});

test("261 keeps op and id, and reads only ModelStatus (decimal) and BNpcNameID (hex)", () => {
  expect(
    events(
      `261|${time}|Change|4000ABD8|BNpcNameID|1EF2|Heading|0.0000|c`,
      `261|${time}|Change|4000ADAE|ModelStatus|16384|c`,
      `261|${time}|Change|10057926|ModelStatus|1073743872|c`,
      `261|${time}|Remove|4000AE59|c`,
      `261|${time}|Add|10045E34|CurrentMP|10000|Job|28|c`,
    ),
  ).toEqual([
    expect.objectContaining({
      type: "combatant-memory",
      op: "change",
      id: "4000ABD8",
      bNpcNameId: 0x1ef2,
      modelStatus: undefined,
    }),
    expect.objectContaining({
      op: "change",
      id: "4000ADAE",
      modelStatus: 16384,
      bNpcNameId: undefined,
    }),
    expect.objectContaining({ id: "10057926", modelStatus: 1073743872 }),
    expect.objectContaining({ op: "remove", id: "4000AE59" }),
    expect.objectContaining({
      op: "add",
      id: "10045E34",
      modelStatus: undefined,
      bNpcNameId: undefined,
    }),
  ]);
});

test("misfit 04, 23 and 261 lines stay raw with invalid-fields; none is an unknown kind", () => {
  const items = events(
    `04|${time}|4000AE59|x|c`, // too few fields
    `23|${time}|10046980|Amor|ZZ|x|Cancelled|c`, // action id not hex
    `261|${time}|Move|4000ABD8|c`, // unknown op
    `261|${time}|Change|4000ABD8|ModelStatus|c`, // a key without a value
    `261|${time}|Change|4000ADAE|ModelStatus|-1|c`, // not a decimal
    `261|${time}|Change|4000ADAE|ModelStatus|4294967296|c`, // over 32 bits
  );
  expect(items.filter((i) => "code" in i).map((i) => i.code)).toEqual(
    Array(6).fill("invalid-fields"),
  );
  expect(items.filter((i) => "type" in i).map((i) => i.type)).toEqual(
    Array(6).fill("raw"),
  );
});
