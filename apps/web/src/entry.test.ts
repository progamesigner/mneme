import { expect, test } from "vitest";
import { addFiles, type Entry } from "./entry";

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
  const done = entry(a, { state: "done", read: 10, report });
  const next = addFiles([done], [file("Network_1.log"), file("Network_2.log")]);
  expect(next.duplicates).toBe(1);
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
  expect(next.duplicates).toBe(1);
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
