import type { LogHeader } from "@review/source-act";
import type { Report } from "./report";

// One entry per chosen file, in reading order; replaced as a whole on every change.
export type Entry = Readonly<{
  file: File;
  state: "waiting" | "reading" | "done" | "error";
  read: number;
  header: LogHeader | undefined;
  report: Report | undefined;
  // True while report holds only the windows read so far, and after reading was stopped part way.
  partial: boolean;
  failure: string | undefined;
  // lost: the worker stopped answering or was killed; memory: it ran out of memory (RangeError).
  failureKind: "lost" | "memory" | undefined;
  // Set by the user for this visit only; they decide whether results show as verified, not the numbers.
  region: string;
  version: string;
}>;

// The plugin's region setting names; others are shown as written.
export const REGIONS = ["Global", "TraditionalChinese", "Chinese", "Korean"];

// Adds files not chosen before (same name, size and time), in name order: ACT names files by date.
// A file stopped or failed part way is read again in its place; duplicates counts files skipped.
export function addFiles(entries: readonly Entry[], picked: readonly File[]) {
  const key = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
  const chosen = new Map(picked.map((f) => [key(f), f]));
  let again = 0;
  const kept = entries.map((e) => {
    const file = chosen.get(key(e.file));
    if (!file || !(e.state === "error" || (e.state === "done" && e.partial)))
      return e;
    again++;
    return Object.freeze({
      ...e,
      file,
      state: "waiting" as const,
      read: 0,
      header: undefined,
      report: undefined,
      partial: false,
      failure: undefined,
      failureKind: undefined,
    });
  });
  const known = new Set(entries.map((e) => key(e.file)));
  const fresh = picked.filter((f) => !known.has(key(f)));
  const added = fresh
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((file) =>
      Object.freeze({
        file,
        state: "waiting" as const,
        read: 0,
        header: undefined,
        report: undefined,
        partial: false,
        failure: undefined,
        failureKind: undefined,
        region: "",
        version: "",
      }),
    );
  return {
    entries: [...kept, ...added],
    duplicates: picked.length - fresh.length - again,
  };
}
