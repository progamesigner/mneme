import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { addFiles, type Entry } from "./entry";
import { type BatchFile, readBatch, type WorkerMessage } from "./read-batch";
import { buildReport, groupFiles, numberReport } from "./report";
import { headOf, openSaved, type SavedStore } from "./saved";
import { entryOf, summarize, useSaved } from "./saved-state";
import { syntheticLog } from "./synthetic-log";
import { listFights } from "./trends";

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

test("a saved report keeps its address when its log is read again or has grown; another log gets its own", async () => {
  const saved = useSaved(
    () => openSaved(new IDBFactory()),
    () => 1,
  );
  await settle();
  const done = read();
  const at = (text: string, lastModified: number) =>
    new File([text], "Network_1.log", { lastModified });
  const save = async (file: File) => {
    await saved.keep(
      finished(done, { file, read: file.size }),
      done.actors,
      headOf(file),
    );
    return saved.list.value.find((m) => m.size === file.size)?.ref;
  };
  const first = await save(at(LOG, 7));
  expect(first).toMatch(/^[a-z2-7]{10}$/);
  expect(await save(at(LOG, 7))).toBe(first);
  expect(await save(at(`${LOG}more lines\n`, 8))).toBe(first);
  const other = await save(at(`other ${LOG}`, 9));
  expect(other).toMatch(/^[a-z2-7]{10}$/);
  expect(other).not.toBe(first);
  expect(saved.list.value[0]?.summary).toEqual({
    zones: [],
    pulls: 0,
    clears: 0,
    bestWipe: undefined,
    startMs: expect.any(Number),
  });
});

test("the summary counts the pulls of boss fights, their clears and the closest wipe", () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const fights = listFights(groupFiles([report])).filter((f) => f.target);
  const pulls = fights.flatMap((f) => f.pulls);
  const s = summarize(report);
  expect(s.pulls).toBe(pulls.length);
  expect(s.pulls).toBeGreaterThan(1);
  expect(s.clears).toBe(
    pulls.filter((p) => p.window.outcome === "clear").length,
  );
  expect(s.bestWipe).toBe(
    Math.min(
      ...pulls.flatMap((p) =>
        p.window.outcome === "wipe" && p.remaining !== undefined
          ? [p.remaining]
          : [],
      ),
    ),
  );
  expect(s.zones.length).toBeGreaterThan(0);
  expect(s.startMs).toBe(
    report.windows.find((w) => w.status === "summary")?.startMs,
  );
});

test("a report saved before addresses gets a ref when listed, and keeps it", async () => {
  const factory = new IDBFactory();
  const store = await openSaved(factory);
  const done = read();
  const old = {
    id: "Network_1.log|10|7",
    name: "Network_1.log",
    size: 10,
    lastModified: 7,
    region: "",
    version: "",
    header: done.header,
    readAt: 1,
    app: "2.0.4",
    analysis: 1,
    fights: 1,
    head: "",
  };
  await store.save(old, { actors: done.actors });
  // ready, not a count of timer ticks: fake-indexeddb steps on setImmediate, which a 0 ms timer may beat.
  const first = useSaved(() => openSaved(factory));
  await first.ready;
  const ref = first.list.value[0]?.ref;
  expect(ref).toMatch(/^[a-z2-7]{10}$/);
  expect(first.list.value[0]?.summary).toBeUndefined();
  const again = useSaved(() => openSaved(factory));
  await again.ready;
  expect(again.list.value[0]?.ref).toBe(ref);
  first.dispose();
  again.dispose();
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
