import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { ANALYSIS_VERSION } from "./analysis-version";
import { buildReport } from "./report";
import {
  failureOf,
  freshness,
  joinPlayers,
  openSaved,
  type SavedMeta,
} from "./saved";

const encoder = new TextEncoder();
const T = (s: number) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.0000000+08:00`;
const combatant = (id: string, job: number) =>
  `03|${T(0)}|${id}|Name${id}|${job.toString(16)}|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
const combat = (s: number, on: boolean) => `260|${T(s)}|${+on}|${+on}|1|1|c\n`;
const hit = (s: number, src: string, damage: number) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  tail[23] = "00";
  const pairs = ["3", `${damage.toString(16)}0000`, ...Array(14).fill("0")];
  return `21|${T(s)}|${src}|Caster|7|Ability|40001299|Target|${[...pairs, ...tail].join("|")}|c\n`;
};
// Two short pulls with names, hits and a death, so the report has optional and nested fields.
const LOG = [
  combatant("10000001", 0x18),
  combatant("10000002", 0x15),
  combat(1, true),
  hit(2, "10000002", 3000),
  hit(3, "10000001", 1000),
  `25|${T(4)}|10000002|Name|40001299|Target|c\n`,
  combat(5, false),
  combat(9, true),
  hit(10, "10000001", 2000),
  combat(11, false),
].join("");
const report = () => buildReport([encoder.encode(LOG)]);

const meta = (id: string, change: Partial<SavedMeta> = {}): SavedMeta => ({
  id,
  name: `${id}.log`,
  size: 100,
  lastModified: 1,
  region: "",
  version: "",
  header: {
    records: 7,
    invalid: 0,
    plugin: "2.7.0.0",
    language: undefined,
    region: undefined,
  },
  readAt: 5,
  app: "v1.7.0",
  analysis: ANALYSIS_VERSION,
  fights: 1,
  ...change,
});

test("a saved report comes back exactly as it was built", async () => {
  const store = await openSaved(new IDBFactory());
  const built = report();
  expect(built.windows.length).toBeGreaterThan(0);
  const players: [number, number][] = [
    [0x10000001, 1],
    [0x10000002, 2],
  ];
  await store.save(meta("a"), { report: built, players });
  const back = await store.load("a");
  expect(back?.report).toStrictEqual(built);
  expect(JSON.stringify(back?.report)).toBe(JSON.stringify(built));
  expect(back?.players).toEqual(players);
});

test("undefined inside arrays and fields stays undefined, as a structured clone keeps it", async () => {
  const store = await openSaved(new IDBFactory());
  const built = report();
  const odd = {
    ...built,
    windows: built.windows.map((w) => ({
      ...w,
      mp: [undefined, 5, undefined],
      bonusPercent: [undefined],
      zone: undefined,
    })),
  } as unknown as typeof built;
  await store.save(meta("a"), { report: odd, players: [] });
  const back = await store.load("a");
  expect(back?.report).toStrictEqual(odd);
  const first = back?.report.windows[0] as unknown as
    | { mp: unknown[] }
    | undefined;
  expect(first?.mp).toHaveLength(3);
  expect(first?.mp[0]).toBeUndefined();
  expect(first?.mp[1]).toBe(5);
});

test("the list holds only the details, newest read first, and a file saved again replaces the old one", async () => {
  const store = await openSaved(new IDBFactory());
  const body = { report: report(), players: [] };
  await store.save(meta("a", { readAt: 1 }), body);
  await store.save(meta("b", { readAt: 2 }), body);
  await store.save(meta("a", { readAt: 3, region: "Global" }), body);
  const list = await store.list();
  expect(list.map((m) => [m.id, m.readAt, m.region])).toEqual([
    ["a", 3, "Global"],
    ["b", 2, ""],
  ]);
  expect(list[0]).not.toHaveProperty("report");
});

test("region and version can be changed after saving", async () => {
  const store = await openSaved(new IDBFactory());
  await store.save(meta("a"), { report: report(), players: [] });
  await store.update("a", { version: "7.3" });
  await store.update("missing", { version: "7.3" });
  expect((await store.list()).map((m) => [m.id, m.version])).toEqual([
    ["a", "7.3"],
  ]);
});

test("deleting one or all removes the details and the report", async () => {
  const store = await openSaved(new IDBFactory());
  const body = { report: report(), players: [] };
  await store.save(meta("a"), body);
  await store.save(meta("b"), body);
  await store.remove("a");
  expect((await store.list()).map((m) => m.id)).toEqual(["b"]);
  expect(await store.load("a")).toBeUndefined();
  await store.clear();
  expect(await store.list()).toEqual([]);
  expect(await store.load("b")).toBeUndefined();
});

test("two tabs share one store", async () => {
  const factory = new IDBFactory();
  const one = await openSaved(factory);
  const two = await openSaved(factory);
  await one.save(meta("a"), { report: report(), players: [] });
  expect((await two.list()).map((m) => m.id)).toEqual(["a"]);
  await two.remove("a");
  expect(await one.list()).toEqual([]);
});

test("a tab with an older store closes it when a newer page upgrades, and says so", async () => {
  const factory = new IDBFactory();
  let closed = false;
  const old = await openSaved(factory, () => {
    closed = true;
  });
  const upgrade = factory.open("mneme", 99);
  await new Promise((resolve) => {
    upgrade.onsuccess = resolve;
  });
  upgrade.result.close();
  expect(closed).toBe(true);
  await expect(old.list()).rejects.toThrow();
});

test("a browser without IndexedDB or one that refuses it is reported as unavailable", async () => {
  await expect(openSaved(undefined)).rejects.toMatchObject({
    name: "UnavailableError",
  });
  const refusing = {
    open: () => {
      throw new DOMException("no", "InvalidStateError");
    },
  } as unknown as IDBFactory;
  const error = await openSaved(refusing).catch((e) => e);
  expect(failureOf(error)).toBe("unavailable");
});

test("a full disk is told apart from other failures", () => {
  expect(failureOf(new DOMException("full", "QuotaExceededError"))).toBe(
    "quota",
  );
  expect(failureOf(new DOMException("x", "UnknownError"))).toBe("failed");
  expect(failureOf(new DOMException("x", "SecurityError"))).toBe("unavailable");
});

test("a report from another analysis version is never current", () => {
  expect(freshness(meta("a", { analysis: 2 }), 2)).toBe("current");
  expect(freshness(meta("a", { analysis: 1 }), 2)).toBe("older");
  expect(freshness(meta("a", { analysis: 3 }), 2)).toBe("newer");
});

test("details in a shape this page does not know are marked, never opened as current", () => {
  const known = meta("a");
  expect(freshness({ ...known, extra: 1 } as SavedMeta)).toBe("current");
  const odd = [
    { ...known, header: undefined },
    { ...known, header: { ...known.header, plugin: 3 } },
    { ...known, header: { ...known.header, records: undefined } },
    { ...known, analysis: "1" },
    { ...known, readAt: undefined },
  ];
  for (const m of odd)
    expect(freshness(m as unknown as SavedMeta)).toBe("unknown");
});

test("a saved report joins the open files only when no player would get two numbers", () => {
  const open: [number, number][] = [
    [11, 1],
    [12, 2],
  ];
  expect(joinPlayers(open, [[11, 1]])).toEqual(open);
  expect(
    joinPlayers(open, [
      [11, 1],
      [12, 2],
      [13, 3],
    ]),
  ).toEqual([...open, [13, 3]]);
  expect(joinPlayers([], [[13, 1]])).toEqual([[13, 1]]);
  // The same player with another number, or another player with the same number.
  expect(joinPlayers(open, [[11, 2]])).toBeUndefined();
  expect(joinPlayers(open, [[14, 2]])).toBeUndefined();
});
