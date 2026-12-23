import { expect, test } from "vitest";
import { type AttributedItem, attributeActionEffects } from "./attribution";
import {
  type ActionEffect,
  type AddCombatant,
  decodeActEvents,
  type Effect,
} from "./events";
import {
  createJobTable,
  type JobSummaryItem,
  summarizeWithJobs,
  summaryKinds,
} from "./jobs";

const T = (s: number) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.0000000+08:00`;
const mark = (n: number, s: number) => ({
  lineNumber: n,
  byteOffset: 0,
  timestamp: T(s),
});
const combatant = (
  id: string,
  jobId: number,
  line = 1,
  ownerId?: string,
  level: number | "none" = 100,
): AttributedItem => ({
  type: "combatant",
  event: {
    type: "add-combatant",
    lineNumber: line,
    byteOffset: 0,
    timestamp: T(0),
    id,
    name: "n",
    jobId,
    level: level === "none" ? undefined : level,
    ownerId,
    npcNameId: 0,
    worldId: undefined,
    checksum: "c",
  } satisfies AddCombatant,
});
const dmgEffect = (n: number): Effect => ({
  kind: "damage",
  outcome: "damage",
  flags: "3",
  value: "0",
  damage: n,
  critical: false,
  directHit: false,
});
const hit = (
  line: number,
  sec: number,
  source: string,
  amount: number,
  owner?: string,
): AttributedItem => ({
  type: "action-effect",
  window: mark(2, 1),
  event: {
    type: "action-effect",
    aoe: false,
    lineNumber: line,
    byteOffset: 0,
    timestamp: T(sec),
    sourceId: source,
    sourceName: "s",
    actionId: 1,
    actionName: "a",
    targetId: "40000001",
    targetName: "t",
    targetHp: undefined,
    targetMaxHp: undefined,
    sourceMp: undefined,
    sequence: "0",
    targetIndex: 0,
    targetCount: 1,
    ownerId: owner,
    effects: [dmgEffect(amount)],
    checksum: "c",
  } satisfies ActionEffect,
});
const closed = (): AttributedItem => ({
  type: "encounter",
  encounter: {
    zone: undefined,
    start: mark(2, 1),
    end: mark(99, 11),
    endReason: "combat-ended",
  },
});
const rowsOf = (items: AttributedItem[]) => {
  const [out] = [...summarizeWithJobs(items)];
  if (out?.type !== "result" || out.result.skills.status !== "summary")
    throw Error(JSON.stringify(out));
  return out.result.skills.summary.rows.map((r) => [
    r.actor.toString(16),
    r.job,
  ]);
};

test("rows carry the job of their player; a pet's row carries its owner's job", () => {
  expect(
    rowsOf([
      combatant("10000001", 0x18),
      combatant("10000002", 0x21),
      hit(3, 2, "10000001", 300),
      hit(4, 3, "10000002", 100),
      hit(5, 4, "40000009", 200, "10000002"),
      closed(),
    ]),
  ).toEqual([
    ["10000001", 0x18],
    ["10000002", 0x21],
  ]);
});

test("a player with no 03 line is shown as unknown, never as job 0", () => {
  expect(
    rowsOf([
      combatant("10000001", 0x18),
      hit(3, 2, "10000001", 5),
      hit(4, 3, "10000007", 9),
      closed(),
    ]),
  ).toEqual([
    ["10000007", "unknown"],
    ["10000001", 0x18],
  ]);
});

test("the latest 03 before the window's end wins; one after it does not apply", () => {
  expect(
    rowsOf([
      combatant("10000001", 0x18),
      hit(3, 2, "10000001", 5),
      combatant("10000001", 0x19, 4),
      closed(),
      combatant("10000001", 0x1a, 100),
    ]),
  ).toEqual([["10000001", 0x19]]);
});

test("rows carry the level of the latest 03 before the window's end (synced duties log the synced level)", () => {
  const levels = (items: AttributedItem[]) => {
    const [out] = [...summarizeWithJobs(items)];
    if (out?.type !== "result" || out.result.skills.status !== "summary")
      throw Error();
    return out.result.skills.summary.rows.map((r) => [
      r.actor.toString(16),
      r.level,
    ]);
  };
  expect(
    levels([
      combatant("10000001", 0x18, 1, undefined, 100),
      combatant("10000002", 0x18, 2, undefined, "none"),
      combatant("10000001", 0x18, 3, undefined, 50),
      hit(4, 2, "10000001", 5),
      hit(5, 3, "10000002", 4),
      hit(6, 4, "10000003", 3),
      closed(),
      combatant("10000001", 0x18, 100, undefined, 100),
    ]),
  ).toEqual([
    ["10000001", 50],
    ["10000002", undefined],
    ["10000003", undefined],
  ]);
});

test("a player 03 with job 0 does not become a job", () => {
  expect(
    rowsOf([combatant("10000001", 0), hit(3, 2, "10000001", 5), closed()]),
  ).toEqual([["10000001", "unknown"]]);
});

const event = (id: string, jobId: number): AddCombatant =>
  (combatant(id, jobId) as { event: AddCombatant }).event;

test("the table keeps only players that were seen and one entry per player", () => {
  const table = createJobTable();
  for (let i = 0; i < 1000; i++) {
    table.observe(event(`40${String(i).padStart(6, "0")}`, 0));
  }
  expect(table.size).toBe(0);
  for (let i = 0; i < 1000; i++) table.observe(event("10000001", 0x18));
  expect(table.size).toBe(1);
  expect(table.get("10000001")).toBe(0x18);
  expect(table.get("10000002")).toBeUndefined();
});

test("results stay frozen and the 03 items do not change the window rows or diagnostics", () => {
  const [out] = [
    ...summarizeWithJobs([
      combatant("10000001", 0x18),
      hit(3, 2, "10000001", 5),
      closed(),
    ]),
  ];
  expect(Object.isFrozen(out)).toBe(true);
  if (out?.type !== "result" || out.result.skills.status !== "summary")
    throw Error();
  expect(Object.isFrozen(out.result.skills.summary.rows)).toBe(true);
  expect(out.result.skills.summary.rows.every(Object.isFrozen)).toBe(true);
});

test("rows carry the cactbot abbreviation of their job code", () => {
  const [out] = [
    ...summarizeWithJobs([
      combatant("10000001", 0x18),
      combatant("10000002", 0x15),
      hit(3, 2, "10000001", 300),
      hit(4, 3, "10000002", 100),
      closed(),
    ]),
  ];
  if (out?.type !== "result" || out.result.skills.status !== "summary")
    throw Error();
  expect(out.result.skills.summary.rows.map((r) => r.abbreviation)).toEqual([
    "WHM",
    "WAR",
  ]);
});

test("a code with no abbreviation and a player without 03 both show unknown; only the code is diagnosed", () => {
  const out: JobSummaryItem[] = [
    ...summarizeWithJobs([
      combatant("10000001", 0x63),
      hit(3, 2, "10000001", 300),
      hit(4, 3, "10000002", 100),
      closed(),
    ]),
  ];
  expect(out.map((i) => i.type)).toEqual(["diagnostic", "result"]);
  expect(out[0]).toEqual({
    type: "diagnostic",
    code: "unknown-job-code",
    windowId: 2,
    jobId: 0x63,
  });
  const result = out[1];
  if (result?.type !== "result" || result.result.skills.status !== "summary")
    throw Error();
  expect(
    result.result.skills.summary.rows.map((r) => [r.job, r.abbreviation]),
  ).toEqual([
    [0x63, "unknown"],
    ["unknown", "unknown"],
  ]);
});

test("one unmapped code is diagnosed once per window, however many players share it", () => {
  const out = [
    ...summarizeWithJobs([
      combatant("10000001", 0x63),
      combatant("10000002", 0x63, 2),
      hit(3, 2, "10000001", 300),
      hit(4, 3, "10000002", 100),
      closed(),
    ]),
  ];
  expect(out.filter((i) => i.type === "diagnostic")).toHaveLength(1);
});

test("decoding only summaryKinds gives the same summaries as decoding every line", () => {
  const time = (s: number) => T(s).replace(".0000000", ".1230000");
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  tail[23] = "00";
  const hitLine = (s: number, src: string) =>
    `21|${time(s)}|${src}|C|7|A|40001299|T|${["3", "4620000", ...Array(14).fill("0"), ...tail].join("|")}|c\n`;
  const log = [
    `01|${time(0)}|31F|zone|c\n`,
    `03|${time(0)}|10000001|N|18|64|0000|FBF|W|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`,
    `00|${time(1)}|0038||chat|c\n`,
    `260|${time(1)}|1|1|1|1|c\n`,
    `26|${time(2)}|31|buff|20.00|10000001|N|10000001|N|00|1|1|c\n`,
    hitLine(2, "10000001"),
    `37|${time(3)}|10000001|N|0|1|1|c\n`,
    hitLine(3, "10000001"),
    `260|${time(4)}|0|0|1|1|c\n`,
  ].join("");
  const bytes = new TextEncoder().encode(log);
  const run = (kinds?: ReadonlySet<string>) => [
    ...summarizeWithJobs(
      attributeActionEffects(decodeActEvents([bytes], kinds)),
    ),
  ];
  const all = run();
  expect(all.some((i) => i.type === "result")).toBe(true);
  expect(run(summaryKinds)).toEqual(all);
  const count = (kinds?: ReadonlySet<string>) =>
    [...decodeActEvents([bytes], kinds)].length;
  expect(count(summaryKinds)).toBeLessThan(count());
});
