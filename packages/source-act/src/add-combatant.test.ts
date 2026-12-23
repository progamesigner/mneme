import { expect, test } from "vitest";
import { decodeActEvents } from "./events";

const encoder = new TextEncoder();
const time = "2026-12-13T12:34:56.1234567+08:00";

// LogGuide line 03 minus type and timestamp: 20 fields, id, name, job, level, owner first.
function line(over: Record<number, string> = {}, length = 20): string {
  const fields = [
    "10FF0001",
    "Synthetic",
    "18",
    "64",
    "0000",
    "FBF",
    "World",
    "0",
    "0",
    "100",
    "100",
    "10000",
    "10000",
    "",
    "",
    "1.5",
    "2.5",
    "3.5",
    "0.5",
    "checksum",
  ];
  for (const [i, v] of Object.entries(over)) fields[Number(i)] = v;
  return `03|${time}|${fields.slice(0, length).join("|")}\n`;
}
const decode = (...lines: string[]) => [
  ...decodeActEvents([encoder.encode(lines.join(""))]),
];

test("a 03 line yields id, name, job, level and owner, and is not an unknown kind", () => {
  const items = decode(line());
  expect(items).toEqual([
    {
      type: "event",
      event: {
        type: "add-combatant",
        lineNumber: 1,
        byteOffset: 0,
        timestamp: time,
        id: "10FF0001",
        name: "Synthetic",
        jobId: 0x18,
        level: 100,
        ownerId: undefined,
        npcNameId: 0,
        worldId: 0xfbf,
        checksum: "checksum",
      },
    },
  ]);
});

test("a level that is not one or two hex digits is undefined; the line stays typed", () => {
  for (const level of ["", "100", "G1"]) {
    const [item] = decode(line({ 3: level }));
    if (item?.type !== "event" || item.event.type !== "add-combatant") {
      throw Error(level);
    }
    expect(item.event.level).toBeUndefined();
  }
  const [synced] = decode(line({ 3: "32" }));
  expect(synced?.type === "event" && synced.event).toMatchObject({
    level: 50,
  });
});

test("the home world id is read as hex, and is undefined when missing or not one", () => {
  const worlds = ["2D", "0", "0000", "", "G1", "12345"].map((id) => {
    const [item] = decode(line({ 5: id }));
    return item?.type === "event" && item.event.type === "add-combatant"
      ? item.event.worldId
      : "not typed";
  });
  expect(worlds).toEqual([45, ...Array(5).fill(undefined)]);
});

test("the BNpcNameID is read as a decimal, and is undefined when it is not one", () => {
  const ids = (["1398", "0", "", "x1", "12345678901234567"] as const).map(
    (id) => {
      const [item] = decode(line({ 7: id }));
      return item?.type === "event" && item.event.type === "add-combatant"
        ? item.event.npcNameId
        : "not typed";
    },
  );
  expect(ids).toEqual([1398, 0, undefined, undefined, undefined]);
});

test("an owner other than zeros is kept as the owner id", () => {
  const [item] = decode(line({ 0: "4000ABCD", 2: "00", 4: "10FF0001" }));
  if (item?.type !== "event" || item.event.type !== "add-combatant") {
    throw Error();
  }
  expect(item.event.ownerId).toBe("10FF0001");
  expect(item.event.jobId).toBe(0);
});

test("a wrong field count or non-hex id, job or owner stays raw with invalid-fields", () => {
  const bad = [
    line({}, 19),
    line({}, 20).replace("|10FF0001|", "|XYZ|"),
    line({ 2: "Q1" }),
    line({ 2: "" }),
    line({ 4: "zz" }),
  ];
  for (const text of bad) {
    const items = decode(text);
    expect(items.map((i) => i.type)).toEqual(["event", "diagnostic"]);
    expect(items[0]).toMatchObject({ event: { type: "raw" } });
    expect(items[1]).toEqual({
      type: "diagnostic",
      diagnostic: { code: "invalid-fields", lineNumber: 1, byteOffset: 0 },
    });
  }
});
