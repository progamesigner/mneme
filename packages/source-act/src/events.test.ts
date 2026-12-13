import { expect, test } from "vitest";
import { decodeActEvents } from "./events";

const encoder = new TextEncoder();
const time = "2026-12-13T12:34:56.1234567+08:00";
const lines = [
  `01|${time}|31F|合成區域🙂|checksum0\r\n`,
  `260|${time}|1|0|1|0|checksum1\r\n`,
  `260|${time}|0|1|0|1|checksum2\n`,
  `00|${time}|0038||text|checksum3\n`,
  `999|${time}|opaque|checksum4\n`,
  `01|${time}|XYZ|synthetic|checksum5\n`,
  `01|${time}|1F|synthetic|extra|checksum6\n`,
  `260|${time}|2|0|0|0|checksum7\n`,
  `260|${time}|1|0|0|checksum8`,
];
const fixture = encoder.encode(lines.join(""));
const offsets = lines.map(
  (_, i) => encoder.encode(lines.slice(0, i).join("")).byteLength,
);
const at = (i: number) => ({ lineNumber: i + 1, byteOffset: offsets[i] });
const raw = (i: number, kind: string, fields: string[]) => ({
  type: "raw",
  record: { ...at(i), kind, timestamp: time, fields },
});

const expected = [
  {
    type: "event",
    event: {
      type: "change-zone",
      ...at(0),
      timestamp: time,
      zoneId: 0x31f,
      zoneName: "合成區域🙂",
      checksum: "checksum0",
    },
  },
  {
    type: "event",
    event: {
      type: "in-combat",
      ...at(1),
      timestamp: time,
      inActCombat: true,
      inGameCombat: false,
      actChanged: true,
      gameChanged: false,
      checksum: "checksum1",
    },
  },
  {
    type: "event",
    event: {
      type: "in-combat",
      ...at(2),
      timestamp: time,
      inActCombat: false,
      inGameCombat: true,
      actChanged: false,
      gameChanged: true,
      checksum: "checksum2",
    },
  },
  { type: "event", event: raw(3, "00", ["0038", "", "text", "checksum3"]) },
  { type: "event", event: raw(4, "999", ["opaque", "checksum4"]) },
  { type: "diagnostic", diagnostic: { code: "unknown-record-type", ...at(4) } },
  {
    type: "event",
    event: raw(5, "01", ["XYZ", "synthetic", "checksum5"]),
  },
  { type: "diagnostic", diagnostic: { code: "invalid-fields", ...at(5) } },
  {
    type: "event",
    event: raw(6, "01", ["1F", "synthetic", "extra", "checksum6"]),
  },
  { type: "diagnostic", diagnostic: { code: "invalid-fields", ...at(6) } },
  {
    type: "event",
    event: raw(7, "260", ["2", "0", "0", "0", "checksum7"]),
  },
  { type: "diagnostic", diagnostic: { code: "invalid-fields", ...at(7) } },
  {
    type: "event",
    event: raw(8, "260", ["1", "0", "0", "checksum8"]),
  },
  { type: "diagnostic", diagnostic: { code: "invalid-fields", ...at(8) } },
];

test("types 01 ChangeZone and 260 InCombat, keeps everything else raw", () => {
  expect([...decodeActEvents([fixture])]).toEqual(expected);
});

test("fields that do not match the documented layout stay raw with a diagnostic", () => {
  const items = [...decodeActEvents([fixture])];
  const typed = items.filter(
    (item) => item.type === "event" && item.event.type !== "raw",
  );
  expect(typed).toHaveLength(3);
  expect(
    items.filter(
      (item) =>
        item.type === "diagnostic" && item.diagnostic.code === "invalid-fields",
    ),
  ).toHaveLength(4);
});

test("every byte split and fixed chunk size matches whole-input decoding", () => {
  for (let split = 0; split <= fixture.length; split++) {
    expect([
      ...decodeActEvents([fixture.subarray(0, split), fixture.subarray(split)]),
    ]).toEqual(expected);
  }
  for (const size of [1, 2, 3, 7, 64, 4097]) {
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < fixture.length; i += size) {
      chunks.push(fixture.subarray(i, i + size));
    }
    expect([...decodeActEvents(chunks)]).toEqual(expected);
  }
});

test("envelope errors still surface and typed items are frozen", () => {
  const items = [
    ...decodeActEvents([encoder.encode(`garbage\n01|${time}|1|a|c\n`)]),
  ];
  expect(items[0]).toEqual({
    type: "diagnostic",
    diagnostic: { code: "invalid-record", lineNumber: 1, byteOffset: 0 },
  });
  for (const item of items) {
    expect(Object.isFrozen(item)).toBe(true);
    if (item.type === "event") expect(Object.isFrozen(item.event)).toBe(true);
  }
});

test("a kinds filter yields exactly the unfiltered items of those kinds", () => {
  const kinds = new Set(["01", "260"]);
  const kindAt = (lineNumber: number) => lines[lineNumber - 1]?.split("|")[0];
  const kept = expected.filter((item) => {
    const lineNumber =
      item.type === "event"
        ? ((
            item.event as {
              lineNumber?: number;
              record?: { lineNumber: number };
            }
          ).lineNumber ??
          (item.event as { record: { lineNumber: number } }).record.lineNumber)
        : (item.diagnostic as { lineNumber: number }).lineNumber;
    return kinds.has(kindAt(lineNumber) ?? "");
  });
  expect(kept.length).toBeLessThan(expected.length);
  for (let split = 0; split <= fixture.length; split++) {
    expect([
      ...decodeActEvents(
        [fixture.subarray(0, split), fixture.subarray(split)],
        kinds,
      ),
    ]).toEqual(kept);
  }
});
