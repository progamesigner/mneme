import { expect, test } from "vitest";
import { ANALYSIS_VERSION } from "./analysis-version";
import { addFiles, type Entry, fileKey, openSavedIn } from "./entry";
import type { SavedMeta } from "./saved";

const file = (name: string, size = 10) =>
  new File(["x".repeat(size)], name, { lastModified: 1 });
const entry = (f: File, change: Partial<Entry>): Entry =>
  Object.freeze({
    ...addFiles([], [f]).entries[0],
    ...change,
  }) as Entry;
const report = { windows: [], diagnostics: 0, names: {} };

test("a file chosen again is skipped once it was read to the end", () => {
  const a = file("Network_1.log");
  const done = entry(a, { state: "done", read: 10, report, kept: "failed" });
  const next = addFiles([done], [file("Network_1.log"), file("Network_2.log")]);
  expect(next.duplicates).toEqual([fileKey(a)]);
  expect(next.entries.map((e) => [e.file.name, e.state])).toEqual([
    ["Network_1.log", "done"],
    ["Network_2.log", "waiting"],
  ]);
});

test("a file stopped or failed part way is read again when chosen again, in its place", () => {
  const stopped = entry(file("Network_1.log"), {
    state: "done",
    read: 4,
    report,
    partial: true,
    region: "Global",
  });
  const failed = entry(file("Network_2.log"), {
    state: "error",
    read: 6,
    failure: "lost",
    failureKind: "lost",
  });
  const reading = entry(file("Network_3.log"), {
    state: "reading",
    read: 2,
    report,
    partial: true,
  });
  const picked = [
    file("Network_1.log"),
    file("Network_2.log"),
    file("Network_3.log"),
  ];
  const next = addFiles([stopped, failed, reading], picked);
  expect(next.duplicates).toEqual([fileKey(file("Network_3.log"))]);
  expect(next.entries).toHaveLength(3);
  expect(next.entries[0]).toMatchObject({
    state: "waiting",
    read: 0,
    report: undefined,
    partial: false,
    region: "Global",
  });
  expect(next.entries[1]).toMatchObject({
    state: "waiting",
    read: 0,
    failure: undefined,
    failureKind: undefined,
  });
  expect(next.entries[2]).toBe(reading);
});

const header = {
  records: 10,
  invalid: 0,
  plugin: "3.0.3.7",
  language: undefined,
  region: "TraditionalChinese",
};
const meta = (f: File, change: Partial<SavedMeta> = {}): SavedMeta => ({
  id: fileKey(f),
  name: f.name,
  size: f.size,
  lastModified: f.lastModified,
  region: "TraditionalChinese",
  version: "7.3",
  header,
  readAt: 1,
  app: "2.0.0",
  analysis: ANALYSIS_VERSION - 1,
  fights: 3,
  head: "",
  ...change,
});

test("an opened report from an older analysis is read again in its place, keeping the player's choices", () => {
  const a = file("Network_1.log");
  const opened = entry(a, {
    state: "done",
    read: 10,
    report,
    region: "TraditionalChinese",
    version: "7.3",
    kept: "saved",
    savedAt: 5,
    stale: ANALYSIS_VERSION - 1,
  });
  const next = addFiles([opened], [file("Network_1.log")], [meta(a)]);
  expect(next.duplicates).toEqual([]);
  expect(next.updates).toEqual([fileKey(a)]);
  expect(next.entries).toHaveLength(1);
  expect(next.entries[0]).toMatchObject({
    state: "waiting",
    report: undefined,
    region: "TraditionalChinese",
    version: "7.3",
    kept: undefined,
    savedAt: undefined,
    stale: undefined,
  });
});

test("a saved report not opened, from an older analysis or in a shape this page cannot read, is read with its saved choices", () => {
  const a = file("Network_1.log");
  const b = file("Network_2.log");
  const odd = { id: fileKey(b), region: "Global", version: "7.2" };
  const next = addFiles(
    [],
    [file("Network_1.log"), file("Network_2.log")],
    [meta(a), odd as unknown as SavedMeta],
  );
  expect(next.duplicates).toEqual([]);
  expect(next.updates).toEqual([fileKey(a), fileKey(b)]);
  expect(
    next.entries.map((e) => [e.file.name, e.state, e.region, e.version]),
  ).toEqual([
    ["Network_1.log", "waiting", "TraditionalChinese", "7.3"],
    ["Network_2.log", "waiting", "Global", "7.2"],
  ]);
});

test("a saved report from the current analysis is already on the list", () => {
  const a = file("Network_1.log");
  const next = addFiles(
    [],
    [file("Network_1.log")],
    [meta(a, { analysis: ANALYSIS_VERSION })],
  );
  expect(next.duplicates).toEqual([fileKey(a)]);
  expect(next.entries).toEqual([]);
});

test("a failed or stopped update opens the saved report in the file's place; a finished one stays", () => {
  const a = file("Network_1.log");
  const old = Object.freeze({ ...entry(a, {}), state: "done" as const });
  const saved = meta(a);
  const failed = entry(a, { state: "error", failure: "x" });
  const stopped = entry(a, { state: "done", report, partial: true });
  const fresh = entry(a, { state: "done", report });
  const other = entry(file("Network_2.log"), { state: "done", report });
  expect(openSavedIn([other, failed], saved, old)).toEqual([other, old]);
  expect(openSavedIn([stopped, other], saved, old)).toEqual([old, other]);
  expect(openSavedIn([fresh], saved, old)).toEqual([fresh]);
  expect(openSavedIn([other], saved, old)).toEqual([other, old]);
});

// Deleting a saved report leaves its file among the open ones, where the home page does not list it.
test("a file whose saved report was deleted is read again like a new one", () => {
  const a = file("Network_1.log");
  const deleted = entry(a, {
    state: "done",
    read: 10,
    report,
    region: "Global",
    version: "7.4",
  });
  const next = addFiles([deleted], [file("Network_1.log")]);
  expect(next.duplicates).toEqual([]);
  expect(next.entries).toHaveLength(1);
  expect(next.entries[0]).toMatchObject({
    state: "waiting",
    report: undefined,
    region: "",
    version: "",
  });
  // Put back within the time to undo, it is on the list again.
  const back = [meta(a, { analysis: ANALYSIS_VERSION })];
  expect(addFiles([deleted], [file("Network_1.log")], back).duplicates).toEqual(
    [fileKey(a)],
  );
});

// Whatever state shows "drop the file again to update", dropping the same file never counts as a duplicate.
test("every state that asks for the log again takes the same file again", () => {
  const a = file("Network_1.log");
  const cases: [Entry[], SavedMeta[]][] = [
    [[entry(a, { state: "error", failure: "x" })], []],
    [[entry(a, { state: "done", report, partial: true })], []],
    [
      [entry(a, { state: "done", report, savedAt: 1, stale: 1 })],
      [meta(a, { analysis: 1 })],
    ],
    [[], [meta(a)]],
    [[], [{ id: fileKey(a) } as unknown as SavedMeta]],
    [[entry(a, { state: "error", failure: "x" })], [meta(a)]],
    [[entry(a, { state: "done", report, partial: true })], [meta(a)]],
  ];
  for (const [entries, saved] of cases) {
    const next = addFiles(entries, [file("Network_1.log")], saved);
    expect(next.duplicates).toEqual([]);
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]?.state).toBe("waiting");
  }
});
