import { expect, test } from "vitest";
import { windowsOf } from "./test-log";

// Seconds after 12:00:00 UTC; ms resolution.
const T = (s: number) => {
  const whole = Math.floor(s);
  const ms = Math.round((s - whole) * 1000);
  const mm = String(Math.floor(whole / 60)).padStart(2, "0");
  const ss = String(whole % 60).padStart(2, "0");
  return `2026-12-13T12:${mm}:${ss}.${String(ms).padStart(3, "0")}Z`;
};
const BASE = Date.UTC(2026, 11, 13, 12);
const gain = (
  s: number,
  src: string,
  tgt: string,
  eff: string,
  dur = "30.00",
) => `26|${T(s)}|${eff}|Buff ${eff}|${dur}|${src}|S|${tgt}|P|00|1|1|c`;
const lose = (s: number, src: string, tgt: string, eff: string) =>
  `30|${T(s)}|${eff}|Buff ${eff}|0.00|${src}|S|${tgt}|P|00|1|1|c`;
const combat = (s: number, on: boolean) =>
  `260|${T(s)}|${on ? 1 : 0}|${on ? 1 : 0}|1|1|c`;
const uptime = (...lines: string[]) => windowsOf("uptime", lines);
const rows = (...lines: string[]) =>
  uptime(...lines).map((w) =>
    w.rows.map((r) => [r.target, r.effectId, r.uptimeMs]),
  );

test("a buff gained before the window counts from the window start; share uses the window length", () => {
  const [w] = uptime(
    "01|2026-12-13T12:00:00.000Z|31F|zone|c",
    gain(5, "10000001", "10000002", "31"),
    combat(10, true),
    lose(20, "10000001", "10000002", "31"),
    combat(50, false),
  );
  expect(w).toEqual({
    windowId: 3,
    startMs: BASE + 10000,
    endMs: BASE + 50000,
    rows: [
      {
        target: "10000002",
        effectId: 0x31,
        effectName: "Buff 31",
        uptimeMs: 10000,
        share: 0.25,
        spans: [[BASE + 10000, BASE + 20000]],
        own: [],
      },
    ],
    groups: [],
    bands: [],
  });
  expect(Object.isFrozen(w?.rows[0])).toBe(true);
  expect(Object.isFrozen(w?.rows[0]?.spans[0])).toBe(true);
});

test("a row's spans merge its sources in time order; touching spans join", () => {
  const [w] = uptime(
    combat(0, true),
    gain(1, "10000001", "10000002", "A", "10.00"),
    gain(5, "10000003", "10000002", "A", "10.00"),
    gain(20, "10000001", "10000002", "A", "5.00"),
    gain(25, "10000001", "10000002", "A", "5.00"),
    combat(40, false),
  );
  expect(w?.rows[0]?.spans).toEqual([
    [BASE + 1000, BASE + 15000],
    [BASE + 20000, BASE + 30000],
  ]);
  expect(w?.rows[0]?.uptimeMs).toBe(24000);
});

test("a group row is the union of its effects across ids and sources, per player", () => {
  const lines = [
    "01|2026-12-13T12:00:00.000Z|31F|zone|c",
    combat(0, true),
    // Player 2: 511 from 1 over [10,30), 4D7 from itself over [20,40) and 511 from 3 over [35,45): union 35 s.
    gain(10, "10000001", "10000002", "511", "20.00"),
    gain(20, "10000002", "10000002", "4D7", "20.00"),
    gain(35, "10000003", "10000002", "511", "10.00"),
    // Player 3: only 4D7, and an effect outside every group.
    gain(50, "10000003", "10000003", "4D7", "20.00"),
    gain(50, "10000003", "10000003", "31", "20.00"),
    combat(100, false),
  ];
  const groups = new Map([
    [0x511, "embolden"],
    [0x4d7, "embolden"],
  ]);
  const [w] = windowsOf("uptime", lines, groups);
  expect(w?.groups).toEqual([
    { target: "10000002", group: "embolden", uptimeMs: 35000, share: 0.35 },
    { target: "10000003", group: "embolden", uptimeMs: 20000, share: 0.2 },
  ]);
  expect(w?.rows.map((r) => [r.target, r.effectId, r.uptimeMs])).toEqual([
    ["10000002", 0x4d7, 20000],
    ["10000002", 0x511, 30000],
    ["10000003", 0x31, 20000],
    ["10000003", 0x4d7, 20000],
  ]);
  expect(Object.isFrozen(w?.groups[0])).toBe(true);
  // A group's band: when any player had any of its effects, as ms offsets merged into spans.
  expect(w?.bands).toEqual([
    {
      group: "embolden",
      spans: [
        [BASE + 10000, BASE + 45000],
        [BASE + 50000, BASE + 70000],
      ],
    },
  ]);
  expect(Object.isFrozen(w?.bands[0]?.spans[0])).toBe(true);
});

test("a 30 after the expiry ends the segment at the expiry; a refresh moves the expiry", () => {
  expect(
    rows(
      combat(0, true),
      gain(1, "10000001", "10000002", "A", "5.00"),
      lose(9, "10000001", "10000002", "A"),
      gain(10, "10000001", "10000002", "B", "5.00"),
      gain(13, "10000001", "10000002", "B", "5.00"),
      lose(30, "10000001", "10000002", "B"),
      combat(40, false),
    ),
  ).toEqual([
    [
      ["10000002", 0xa, 5000],
      ["10000002", 0xb, 8000],
    ],
  ]);
});

test("a 26 after a passed expiry ends the old segment there and opens a new one", () => {
  expect(
    rows(
      combat(0, true),
      gain(1, "10000001", "10000002", "A", "2.00"),
      gain(10, "10000001", "10000002", "A", "2.00"),
      lose(11, "10000001", "10000002", "A"),
      combat(40, false),
    ),
  ).toEqual([[["10000002", 0xa, 3000]]]);
});

test("sources merge per player and effect; open segments end at their expiry or the window end", () => {
  expect(
    rows(
      combat(0, true),
      gain(1, "10000001", "10000002", "A", "10.00"),
      gain(5, "10000003", "10000002", "A", "10.00"),
      gain(30, "10000001", "10000003", "B", "9999.99"),
      gain(35, "E0000000", "10000003", "C", "NaN"),
      combat(40, false),
    ),
  ).toEqual([
    [
      ["10000002", 0xa, 14000],
      ["10000003", 0xb, 10000],
      ["10000003", 0xc, 5000],
    ],
  ]);
});

test("non-player targets, segments closed before the window and unterminated windows add nothing", () => {
  expect(
    rows(
      gain(1, "10000001", "40000001", "A"),
      gain(1, "10000001", "10000002", "B"),
      lose(2, "10000001", "10000002", "B"),
      combat(3, true),
      lose(4, "10000001", "40000001", "A"),
      gain(5, "10000001", "11000001", "C"),
      combat(10, false),
      combat(11, true),
      gain(12, "10000001", "10000002", "B"),
    ),
  ).toEqual([[]]);
});

test("own spans: what the player gave itself, also when the same buff from another player replaces it", () => {
  const [A, B] = ["10000001", "10000002"];
  const [w] = uptime(
    combat(0, true),
    // A's buff is replaced by B's a second later; B's own one lasts to its end.
    gain(10, A, A, "31", "20.00"),
    gain(10, A, B, "31", "20.00"),
    lose(11, A, A, "31"),
    gain(11, B, A, "31", "20.00"),
    lose(11, A, B, "31"),
    gain(11, B, B, "31", "20.00"),
    // B's next one reaches A, who gave none.
    gain(50, B, A, "31", "20.00"),
    gain(50, B, B, "31", "20.00"),
    // A's own one ends early and the other's comes after a gap.
    gain(80, A, A, "31", "20.00"),
    lose(85, A, A, "31"),
    gain(90, B, A, "31", "20.00"),
    combat(120, false),
  );
  const at = (spans: readonly (readonly [number, number])[] | undefined) =>
    spans?.map((s) => s.map((t) => (t - BASE) / 1000));
  const [a, b] = w?.rows ?? [];
  expect(at(a?.spans)).toEqual([
    [10, 31],
    [50, 70],
    [80, 85],
    [90, 110],
  ]);
  expect(at(a?.own)).toEqual([
    [10, 30],
    [80, 85],
  ]);
  expect(at(b?.own)).toEqual([
    [11, 31],
    [50, 70],
  ]);
});
