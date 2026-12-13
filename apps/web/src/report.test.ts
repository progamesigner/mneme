import { expect, test } from "vitest";
import { buildReport } from "./report";

const encoder = new TextEncoder();
const T = (s: number, ms = 0) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}0000+08:00`;
const combatant = (id: string, job: number) =>
  `03|${T(0)}|${id}|Name|${job.toString(16)}|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
const combat = (s: number, on: boolean) => `260|${T(s)}|${+on}|${+on}|1|1|c\n`;
// LogGuide line 21: ids, names, 8 flag/value pairs, 30 other fields; damage < 0x10000.
const hit = (s: number, src: string, damage: number, ms = 0) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  tail[23] = "00";
  const pairs = ["3", `${damage.toString(16)}0000`, ...Array(14).fill("0")];
  return `21|${T(s, ms)}|${src}|Caster|7|Ability|40001299|Target|${[...pairs, ...tail].join("|")}|c\n`;
};
const chunks = (text: string, size = 7) => {
  const bytes = encoder.encode(text);
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size)
    out.push(bytes.subarray(i, i + size));
  return out;
};

const log = [
  combatant("10000001", 0x18),
  combatant("10000002", 0x15),
  combat(1, true),
  hit(2, "10000002", 3000),
  hit(3, "10000001", 1000),
  hit(5, "10000002", 1000, 400), // 400 ms after the end, inside the 500 ms grace
  combat(5, false),
  combat(7, true),
  combat(8, false),
  combat(9, true),
  hit(10, "10000001", 2000),
  combat(11, false),
].join("");

test("each window lists anonymous players with job abbreviation, share and DPS", () => {
  const report = buildReport(chunks(log));
  expect(report.windows.map((w) => w.status)).toEqual([
    "summary",
    "no-skill-data",
    "summary",
  ]);
  const [first, , third] = report.windows;
  expect(first?.durationMs).toBe(4000);
  expect(first?.damage).toBe(5000);
  expect(first?.dps).toBe(1250);
  expect(first?.rows).toEqual([
    { player: 1, abbreviation: "WAR", damage: 4000, dps: 1000, share: 0.8 },
    { player: 2, abbreviation: "WHM", damage: 1000, dps: 250, share: 0.2 },
  ]);
  // Numbers follow first appearance in the file, so the same player keeps one number.
  expect(third?.rows.map((r) => [r.player, r.abbreviation])).toEqual([
    [2, "WHM"],
  ]);
  expect(report.diagnostics).toBe(0);
});

test("the report and its rows are frozen, and the same input gives the same report", () => {
  const report = buildReport(chunks(log));
  expect(Object.isFrozen(report)).toBe(true);
  expect(Object.isFrozen(report.windows)).toBe(true);
  expect(report.windows.every(Object.isFrozen)).toBe(true);
  expect(report.windows.every((w) => w.rows.every(Object.isFrozen))).toBe(true);
  expect(buildReport(chunks(log, 4097))).toEqual(report);
});

test("a log without windows gives an empty report, and a cut-off window is invalid", () => {
  expect(buildReport(chunks(combatant("10000001", 0x18))).windows).toEqual([]);
  const open = buildReport(chunks(combat(1, true) + hit(2, "10000001", 10)));
  expect(open.windows.map((w) => [w.status, w.rows.length])).toEqual([
    ["invalid", 0],
  ]);
});
