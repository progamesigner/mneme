import type { LogHeader } from "@review/source-act";
import type { Report } from "./report";

// A chosen log, or the details of the log a saved report was read from.
export type LogFile = Readonly<{
  name: string;
  size: number;
  lastModified: number;
}>;
// Whether this browser kept the finished report: saving, saved, or why not (see failureOf in saved.ts).
export type Kept = "saving" | "saved" | "quota" | "unavailable" | "failed";

// One entry per chosen file or opened saved report, in reading order; replaced as a whole on every change.
export type Entry = Readonly<{
  file: LogFile;
  state: "waiting" | "reading" | "done" | "error";
  read: number;
  header: LogHeader | undefined;
  report: Report | undefined;
  // True while report holds only the windows read so far, and after reading was stopped part way.
  partial: boolean;
  failure: string | undefined;
  // lost: the worker stopped answering or was killed; memory: it ran out of memory (RangeError).
  failureKind: "lost" | "memory" | undefined;
  // Set by the user and kept with a saved report; they decide whether results show as verified, not the numbers.
  region: string;
  version: string;
  kept: Kept | undefined;
  // When the log was read, for a report opened from this browser instead of read from its log now.
  savedAt: number | undefined;
  // The analysis version that computed a saved report, when it is not the current one: its numbers may differ.
  stale: number | undefined;
  // The home page's sample, made from a made-up log: never saved in this browser.
  sample?: true;
}>;

// The plugin's region setting names; others are shown as written.
export const REGIONS = ["Global", "TraditionalChinese", "Chinese", "Korean"];

// The same name, size and modified time is taken as the same file.
export const fileKey = (f: LogFile) => `${f.name}|${f.size}|${f.lastModified}`;

// Adds files not chosen before (same name, size and time), in name order: ACT names files by date.
// A file stopped or failed part way is read again in its place; duplicates counts files skipped.
export function addFiles(entries: readonly Entry[], picked: readonly File[]) {
  const key = fileKey;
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
      kept: undefined,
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
        kept: undefined,
        savedAt: undefined,
        stale: undefined,
      }),
    );
  return {
    entries: [...kept, ...added],
    duplicates: picked.length - fresh.length - again,
  };
}
