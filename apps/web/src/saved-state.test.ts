import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { addFiles, type Entry } from "./entry";
import { type BatchFile, readBatch, type WorkerMessage } from "./read-batch";
import { numberReport } from "./report";
import { headOf, openSaved, type SavedStore } from "./saved";
import { entryOf, useSaved } from "./saved-state";

const T = (s: number) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.0000000+08:00`;
const combatant = (id: string) =>
  `03|${T(0)}|${id}|Name${id}|15|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
const combat = (s: number, on: boolean) => `260|${T(s)}|${+on}|${+on}|1|1|c\n`;
const hit = (s: number, id: string) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  const pairs = ["3", "100000", ...Array(14).fill("0")];
  return `21|${T(s)}|${id}|A|1F|Heavy Swing|40000001|B|${[...pairs, ...tail].join("|")}|c\n`;
};
const LOG =
  "FFXIV_ACT_Plugin Version: 2.7.0.0\n" +
  combatant("10000001") +
  combatant("10000002") +
  combat(1, true) +
  hit(2, "10000001") +
  hit(3, "10000002") +
  `25|${T(4)}|10000002|Name|40000001|Boss|c\n` +
  combat(5, false);

// The done message the worker posts for LOG, read in small slices as the page does in larger ones.
function read() {
  const bytes = new TextEncoder().encode(LOG);
  const file: BatchFile = { size: bytes.length };
  const messages: WorkerMessage[] = [];
  readBatch(
    { files: [file], players: [] },
    (_, start, end) => bytes.slice(start, end),
    (m) => messages.push(m),
    32,
  );
  const done = messages.find((m) => m.type === "done");
  if (done?.type !== "done" || !done.report || !done.actors)
    throw Error("no report");
  return { ...done, actors: done.actors };
}
const LOG_FILE = new File([LOG], "Network_1.log", { lastModified: 7 });
const head = headOf(LOG_FILE);
const finished = (done: ReturnType<typeof read>, change: Partial<Entry> = {}) =>
  Object.freeze({
    ...addFiles([], [LOG_FILE]).entries[0],
    state: "done",
    read: LOG.length,
    header: done.header,
    report: done.report,
    region: "Global",
    ...change,
  }) as Entry;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("opening a saved report gives the same report and player numbers as reading the log did", async () => {
  const saved = useSaved(
    () => openSaved(new IDBFactory()),
    () => 1000,
  );
  await settle();
  const done = read();
  expect(await saved.keep(finished(done), done.actors, head)).toBe("saved");
  const [meta] = saved.list.value;
  expect(meta).toMatchObject({
    name: "Network_1.log",
    region: "Global",
    readAt: 1000,
    fights: 1,
  });
  const body = meta && (await saved.load(meta.id));
  if (!meta || !body || typeof body === "string") throw Error("not loaded");
  expect(body.actors).toStrictEqual(done.actors);
  const players = new Map<number, number>();
  const report = numberReport(body.actors, players);
  expect(report).toStrictEqual(done.report);
  expect([...players]).toEqual(done.players);
  const entry = entryOf(meta, report);
  expect(entry).toMatchObject({
    file: { name: "Network_1.log", lastModified: 7 },
    state: "done",
    partial: false,
    header: done.header,
    region: "Global",
    kept: "saved",
    savedAt: 1000,
    stale: undefined,
  });
  expect(entry.report).toStrictEqual(done.report);
  expect(entryOf({ ...meta, analysis: 0 }, report).stale).toBe(0);
});

test("reading a log that grew replaces its earlier saved report; another log of the same name stays", async () => {
  const saved = useSaved(
    () => openSaved(new IDBFactory()),
    () => 1,
  );
  await settle();
  const done = read();
  const at = (text: string, lastModified: number) =>
    new File([text], "Network_1.log", { lastModified });
  const save = (file: File) =>
    saved.keep(
      finished(done, { file, read: file.size }),
      done.actors,
      headOf(file),
    );
  await save(at(LOG, 7));
  await save(at(`${LOG}more lines\n`, 8));
  expect(saved.list.value.map((m) => m.size)).toEqual([LOG.length + 11]);
  await save(at(`other ${LOG}more lines\n`, 9));
  expect(saved.list.value.map((m) => m.size).sort()).toEqual([
    LOG.length + 11,
    LOG.length + 17,
  ]);
});

test("a page that cannot hash (plain HTTP has no crypto.subtle) still saves, replacing nothing", async () => {
  const saved = useSaved(
    () => openSaved(new IDBFactory()),
    () => 1,
  );
  await settle();
  const done = read();
  const none = () => Promise.reject(new TypeError("no crypto.subtle"));
  expect(await saved.keep(finished(done), done.actors, head)).toBe("saved");
  const grown = new File([`${LOG}more lines\n`], "Network_1.log", {
    lastModified: 8,
  });
  expect(
    await saved.keep(
      finished(done, { file: grown, read: grown.size }),
      done.actors,
      none,
    ),
  ).toBe("saved");
  const heads = Object.fromEntries(
    saved.list.value.map((m) => [m.lastModified, m.head]),
  );
  expect(heads[7]).not.toBe("");
  expect(heads[8]).toBe("");
});

test("a partial or stopped report is not saved", async () => {
  const saved = useSaved(
    () => openSaved(new IDBFactory()),
    () => 1,
  );
  await settle();
  const done = read();
  expect(
    await saved.keep(finished(done, { partial: true }), done.actors, head),
  ).toBe(undefined);
  expect(saved.list.value).toEqual([]);
});

test("a failed save says why and never throws", async () => {
  const full = {
    list: async () => [],
    save: async () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  } as unknown as SavedStore;
  const saved = useSaved(
    async () => full,
    () => 1,
  );
  await settle();
  const done = read();
  expect(await saved.keep(finished(done), done.actors, head)).toBe("quota");

  const off = useSaved(
    async () => {
      throw new DOMException("private", "InvalidStateError");
    },
    () => 1,
  );
  await settle();
  expect(off.status.value).toBe("unavailable");
  expect(await off.keep(finished(done), done.actors, head)).toBe("unavailable");
  expect(await off.load("x")).toBe("unavailable");
  expect(await off.remove("x")).toBe(false);
});

test("another tab's change shows in this tab's list", async () => {
  const factory = new IDBFactory();
  const one = useSaved(
    () => openSaved(factory),
    () => 1,
  );
  const two = useSaved(
    () => openSaved(factory),
    () => 1,
  );
  await settle();
  const done = read();
  await one.keep(finished(done), done.actors, head);
  // BroadcastChannel delivers asynchronously.
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(two.list.value.map((m) => m.name)).toEqual(["Network_1.log"]);
  await two.clear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(one.list.value).toEqual([]);
  one.dispose();
  two.dispose();
});
