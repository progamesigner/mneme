import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { ANALYSIS_VERSION } from "./analysis-version";
import { buildActorReport } from "./report";
import {
  failureOf,
  freshness,
  grownFrom,
  HEAD_BYTES,
  headOf,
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
const actors = () => buildActorReport([encoder.encode(LOG)]);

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
  head: "h",
  ...change,
});

test("a saved report comes back exactly as it was built", async () => {
  const store = await openSaved(new IDBFactory());
  const built = actors();
  expect(built.windows.length).toBeGreaterThan(0);
  await store.save(meta("a"), { actors: built });
  const back = await store.load("a");
  expect(back?.actors).toStrictEqual(built);
  expect(JSON.stringify(back?.actors)).toBe(JSON.stringify(built));
});

test("undefined inside arrays and fields stays undefined, as a structured clone keeps it", async () => {
  const store = await openSaved(new IDBFactory());
  const built = actors();
  const odd = {
    ...built,
    windows: built.windows.map((w) => ({
      ...w,
      mp: [undefined, 5, undefined],
      bonusPercent: [undefined],
      zone: undefined,
    })),
  } as unknown as typeof built;
  await store.save(meta("a"), { actors: odd });
  const back = await store.load("a");
  expect(back?.actors).toStrictEqual(odd);
  const first = back?.actors.windows[0] as unknown as
    | { mp: unknown[] }
    | undefined;
  expect(first?.mp).toHaveLength(3);
  expect(first?.mp[0]).toBeUndefined();
  expect(first?.mp[1]).toBe(5);
});

test("the list holds only the details, newest read first, and a file saved again replaces the old one", async () => {
  const store = await openSaved(new IDBFactory());
  const body = { actors: actors() };
  await store.save(meta("a", { readAt: 1 }), body);
  await store.save(meta("b", { readAt: 2 }), body);
  await store.save(meta("a", { readAt: 3, region: "Global" }), body);
  const list = await store.list();
  expect(list.map((m) => [m.id, m.readAt, m.region])).toEqual([
    ["a", 3, "Global"],
    ["b", 2, ""],
  ]);
  expect(list[0]).not.toHaveProperty("actors");
});

test("region and version can be changed after saving", async () => {
  const store = await openSaved(new IDBFactory());
  await store.save(meta("a"), { actors: actors() });
  await store.update("a", { version: "7.3" });
  await store.update("missing", { version: "7.3" });
  expect((await store.list()).map((m) => [m.id, m.version])).toEqual([
    ["a", "7.3"],
  ]);
});

test("deleting one or all removes the details and the report", async () => {
  const store = await openSaved(new IDBFactory());
  const body = { actors: actors() };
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
  await one.save(meta("a"), { actors: actors() });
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
    { ...known, head: undefined },
  ];
  for (const m of odd)
    expect(freshness(m as unknown as SavedMeta)).toBe("unknown");
});

test("saving can delete the saved reports it replaces in the same step", async () => {
  const store = await openSaved(new IDBFactory());
  await store.save(meta("a"), { actors: actors() });
  await store.save(meta("b"), { actors: actors() });
  await store.save(meta("c"), { actors: actors() }, ["a"]);
  expect((await store.list()).map((m) => m.id).sort()).toEqual(["b", "c"]);
  expect(await store.load("a")).toBeUndefined();
});

test("a log that grew replaces its earlier read; another log with the same name does not", async () => {
  const start = "x".repeat(HEAD_BYTES + 10);
  const grown = new Blob([start, "more lines"]);
  const other = new Blob(["y".repeat(HEAD_BYTES + 10), "more lines"]);
  const small = new Blob(["short log"]);
  const earlier = (id: string, blob: Blob, name = "N.log") =>
    headOf(blob)(Math.min(blob.size, HEAD_BYTES)).then((head) =>
      meta(id, { name, size: blob.size, head }),
    );
  const saved = [
    await earlier("same-start", new Blob([start])),
    await earlier("other-name", new Blob([start]), "M.log"),
    await earlier("short", small),
    await earlier("larger", new Blob([start, "more lines and more"])),
  ];
  const now = { id: "now", name: "N.log", size: grown.size };
  expect(await grownFrom(now, saved, headOf(grown))).toEqual(["same-start"]);
  expect(await grownFrom(now, saved, headOf(other))).toEqual([]);
  // A log shorter than HEAD_BYTES is compared over its whole length.
  const longer = new Blob(["short log", " and the rest"]);
  expect(
    await grownFrom({ ...now, size: longer.size }, saved, headOf(longer)),
  ).toEqual(["short"]);
});

test("the head hash is SHA-256 of the first bytes", async () => {
  expect(await headOf(new Blob(["abc", "def"]))(3)).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});
