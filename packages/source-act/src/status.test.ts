import { expect, test } from "vitest";
import { decodeActEvents } from "./events";

const encoder = new TextEncoder();
const time = "2026-12-13T12:34:56.1234567+08:00";
const decode = (...lines: string[]) => [
  ...decodeActEvents([encoder.encode(lines.map((l) => `${l}\n`).join(""))]),
];

test("a 26 line becomes status-add with the documented fields", () => {
  const items = decode(
    `26|${time}|35|Physical Damage Up|15.00|400009D5|Dark General|10FF0001|Tini|00|48865|48865|c1`,
  );
  expect(items).toEqual([
    {
      type: "event",
      event: {
        type: "status-add",
        lineNumber: 1,
        byteOffset: 0,
        timestamp: time,
        effectId: 0x35,
        effectName: "Physical Damage Up",
        duration: 15,
        sourceId: "400009D5",
        sourceName: "Dark General",
        targetId: "10FF0001",
        targetName: "Tini",
        count: 0,
        checksum: "c1",
      },
    },
  ]);
  expect(Object.isFrozen(items[0]?.type === "event" && items[0].event)).toBe(
    true,
  );
});

test("a 30 line becomes status-remove; blank names, short ids and NaN durations are kept", () => {
  const items = decode(
    `30|${time}|BD|Bio II|0.00|E0000000||4000B262|Mid|01|10851737|51654|c2`,
    `30|${time}|8D1|Lightsteeped|NaN|0000||10FF0001|Tini|0104|103650||c3`,
  );
  const events = items.map((i) => (i.type === "event" ? i.event : undefined));
  expect(events.map((e) => e?.type)).toEqual([
    "status-remove",
    "status-remove",
  ]);
  expect(events[0]).toMatchObject({
    effectId: 0xbd,
    duration: 0,
    sourceId: "E0000000",
    sourceName: "",
    count: 1,
  });
  expect(events[1]).toMatchObject({
    effectId: 0x8d1,
    duration: undefined,
    sourceId: "0000",
    count: 0x104,
  });
});

test("26/30 lines off the 11-field layout stay raw with invalid-fields", () => {
  for (const line of [
    // The LogGuide shows one 12-field 26 example; none occur in the 3.0.3.7 logs.
    `26|${time}|13B|Whispering Dawn|21.00|4000B283|Selene|10FF0002|P|4000016E|00|51893|49487|c`,
    `26|${time}|35|X|15.00|400009D5|Y|10FF0001|Z|00|1|c`,
    `30|${time}|G5|X|0.00|400009D5|Y|10FF0001|Z|00|1|1|c`,
    `30|${time}|35|X|0.00|400009D5|Y|10FF0001|Z||1|1|c`,
    `26|${time}|35|X|15.00|123456789|Y|10FF0001|Z|00|1|1|c`,
  ]) {
    const items = decode(line);
    expect(items.map((i) => i.type)).toEqual(["event", "diagnostic"]);
    expect(items[0]?.type === "event" && items[0].event.type).toBe("raw");
    expect(items[1]).toMatchObject({
      diagnostic: { lineNumber: 1, code: "invalid-fields" },
    });
  }
});
