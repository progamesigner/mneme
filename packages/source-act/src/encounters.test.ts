import { expect, test } from "vitest";
import { windowEncounters } from "./encounters";
import type { ActEventItem } from "./events";
import { decodeActEvents } from "./events";

const time = (n: number) =>
  `2026-12-13T12:00:${String(n).padStart(2, "0")}.5+08:00`;
const src = (n: number) => ({
  lineNumber: n,
  byteOffset: n * 100,
  timestamp: time(n),
});
const zone = (n: number, id: number, name = `z${id}`): ActEventItem => ({
  type: "event",
  event: {
    type: "change-zone",
    ...src(n),
    zoneId: id,
    zoneName: name,
    checksum: "c",
  },
});
const combat = (
  n: number,
  inGameCombat: boolean,
  gameChanged = true,
): ActEventItem => ({
  type: "event",
  event: {
    type: "in-combat",
    ...src(n),
    inActCombat: inGameCombat,
    inGameCombat,
    actChanged: false,
    gameChanged,
    checksum: "c",
  },
});
const raw = (n: number): ActEventItem => ({
  type: "event",
  event: {
    type: "raw",
    record: { ...src(n), kind: "00", fields: [] },
  },
});
const mark = (n: number) => src(n);
const run = (items: ActEventItem[]) => [...windowEncounters(items)];

test("a 260 turning inGameCombat on and off yields one window in the current zone", () => {
  expect(
    run([zone(1, 7), raw(2), combat(3, true), raw(4), combat(5, false)]),
  ).toEqual([
    {
      type: "encounter",
      encounter: {
        zone: { id: 7, name: "z7" },
        start: mark(3),
        end: mark(5),
        endReason: "combat-ended",
      },
    },
  ]);
});

test("back-to-back windows stay separate and keep input order", () => {
  const out = run([
    zone(1, 7),
    combat(2, true),
    combat(3, false),
    combat(4, true),
    combat(5, false),
  ]);
  expect(
    out.map(
      (i) =>
        i.type === "encounter" && [
          i.encounter.start.lineNumber,
          i.encounter.end?.lineNumber,
        ],
    ),
  ).toEqual([
    [2, 3],
    [4, 5],
  ]);
});

test("a zone change closes the window at the 01 line and keeps the old zone", () => {
  expect(
    run([
      zone(1, 7),
      combat(2, true),
      zone(3, 9),
      combat(4, true),
      combat(5, false),
    ]),
  ).toEqual([
    {
      type: "encounter",
      encounter: {
        zone: { id: 7, name: "z7" },
        start: mark(2),
        end: mark(3),
        endReason: "zone-changed",
      },
    },
    {
      type: "encounter",
      encounter: {
        zone: { id: 9, name: "z9" },
        start: mark(4),
        end: mark(5),
        endReason: "combat-ended",
      },
    },
  ]);
});

test("a window still open at end of input is emitted unterminated with a diagnostic", () => {
  expect(run([zone(1, 7), combat(2, true), raw(3)])).toEqual([
    {
      type: "encounter",
      encounter: {
        zone: { id: 7, name: "z7" },
        start: mark(2),
        end: undefined,
        endReason: "unterminated",
      },
    },
    {
      type: "diagnostic",
      diagnostic: {
        lineNumber: 2,
        byteOffset: 200,
        code: "unterminated-encounter",
      },
    },
  ]);
});

test("a repeated start that claims a game change keeps the first start and is reported", () => {
  const out = run([
    zone(1, 7),
    combat(2, true),
    combat(3, true),
    combat(4, false),
  ]);
  expect(out).toEqual([
    {
      type: "diagnostic",
      diagnostic: {
        lineNumber: 3,
        byteOffset: 300,
        code: "duplicate-combat-start",
      },
    },
    {
      type: "encounter",
      encounter: {
        zone: { id: 7, name: "z7" },
        start: mark(2),
        end: mark(4),
        endReason: "combat-ended",
      },
    },
  ]);
});

test("an end that claims a game change without an open window opens nothing and is reported", () => {
  expect(
    run([
      zone(1, 7),
      combat(2, false),
      zone(3, 8),
      combat(4, false),
      combat(5, false, false),
    ]),
  ).toEqual([
    {
      type: "diagnostic",
      diagnostic: {
        lineNumber: 2,
        byteOffset: 200,
        code: "combat-end-without-start",
      },
    },
    {
      type: "diagnostic",
      diagnostic: {
        lineNumber: 4,
        byteOffset: 400,
        code: "combat-end-without-start",
      },
    },
  ]);
});

test("a window opened before any ChangeZone has no zone and is reported", () => {
  expect(run([combat(1, true), combat(2, false)])).toEqual([
    {
      type: "diagnostic",
      diagnostic: { lineNumber: 1, byteOffset: 100, code: "unknown-zone" },
    },
    {
      type: "encounter",
      encounter: {
        zone: undefined,
        start: mark(1),
        end: mark(2),
        endReason: "combat-ended",
      },
    },
  ]);
});

test("a ChangeZone outside combat only updates the zone", () => {
  expect(
    run([zone(1, 7), zone(2, 8), combat(3, true), combat(4, false)])[0],
  ).toMatchObject({
    encounter: { zone: { id: 8 } },
  });
});

test("upstream diagnostics pass through without changing state", () => {
  const upstream: ActEventItem = {
    type: "diagnostic",
    diagnostic: { lineNumber: 3, byteOffset: 300, code: "invalid-fields" },
  };
  const out = run([zone(1, 7), combat(2, true), upstream, combat(4, false)]);
  expect(out.map((i) => i.type)).toEqual(["diagnostic", "encounter"]);
});

test("results are frozen and the input is read lazily", () => {
  let pulled = 0;
  function* source(): Generator<ActEventItem> {
    for (const item of [
      zone(1, 7),
      combat(2, true),
      combat(3, false),
      raw(4),
      raw(5),
    ]) {
      pulled++;
      yield item;
    }
  }
  const it = windowEncounters(source());
  const first = it.next().value;
  expect(pulled).toBe(3);
  expect(Object.isFrozen(first)).toBe(true);
  if (first?.type === "encounter") {
    expect(Object.isFrozen(first.encounter)).toBe(true);
    expect(Object.isFrozen(first.encounter.zone)).toBe(true);
  }
});

test("decodes from bytes end to end", () => {
  const text = [
    `01|${time(1)}|1F|zone|c`,
    `260|${time(2)}|1|1|0|1|c`,
    `260|${time(3)}|0|0|1|1|c`,
    "",
  ].join("\r\n");
  const out = [
    ...windowEncounters(decodeActEvents([new TextEncoder().encode(text)])),
  ];
  expect(out).toMatchObject([
    {
      type: "encounter",
      encounter: {
        zone: { id: 0x1f },
        start: { lineNumber: 2 },
        end: { lineNumber: 3 },
      },
    },
  ]);
});

test("a repeat that leaves inGameCombat unchanged is silent", () => {
  const out = run([
    zone(1, 7),
    combat(2, false, false),
    combat(3, true),
    combat(4, true, false),
    combat(5, false),
  ]);
  expect(out.map((i) => i.type)).toEqual(["encounter"]);
  expect(out[0]).toMatchObject({
    encounter: { start: { lineNumber: 3 }, end: { lineNumber: 5 } },
  });
});

test("a start or end that does not claim a game change still applies and is reported", () => {
  expect(
    run([zone(1, 7), combat(2, true, false), combat(3, false, false)]),
  ).toMatchObject([
    {
      type: "diagnostic",
      diagnostic: { lineNumber: 2, code: "unflagged-combat-change" },
    },
    {
      type: "encounter",
      encounter: { start: { lineNumber: 2 }, end: { lineNumber: 3 } },
    },
    {
      type: "diagnostic",
      diagnostic: { lineNumber: 3, code: "unflagged-combat-change" },
    },
  ]);
});
