import type { LogHeader } from "@review/source-act";
import type { Game } from "./detect";
import type { Report } from "./report";
import { freshness, type SavedMeta } from "./saved";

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
  // What the log itself says of them (detect.ts), used until the user sets a version.
  guess?: Game | undefined;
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

const text = (v: unknown) => (typeof v === "string" ? v : "");

// A file read again in its place: its region and version stay, everything read from it goes.
const again = (e: Entry, file: File): Entry =>
  Object.freeze({
    ...e,
    file,
    state: "waiting" as const,
    read: 0,
    header: undefined,
    guess: undefined,
    report: undefined,
    partial: false,
    failure: undefined,
    failureKind: undefined,
    kept: undefined,
    savedAt: undefined,
    stale: undefined,
  });

// Adds files not chosen before (same name, size and time), in name order: ACT names files by date. A file
// stopped, failed, whose saved report was deleted, or opened from a report of an older analysis is read again in its place. A saved report
// (saved) of an older analysis or in a shape this page cannot read is read again with the player's region and
// version; one of the current analysis is already listed. duplicates and updates are file keys.
export function addFiles(
  entries: readonly Entry[],
  picked: readonly File[],
  saved: readonly SavedMeta[] = [],
) {
  const key = fileKey;
  const chosen = new Map(picked.map((f) => [key(f), f]));
  const metas = new Map(saved.map((m) => [m.id, m]));
  const duplicates: string[] = [];
  const updates: string[] = [];
  const kept = entries.map((e) => {
    const file = chosen.get(key(e.file));
    if (!file) return e;
    chosen.delete(key(e.file));
    // Its saved report was deleted, so no list shows it.
    if (e.state === "done" && !e.partial && !e.kept && !metas.has(key(file)))
      return Object.freeze({ ...again(e, file), region: "", version: "" });
    if (e.stale !== undefined) updates.push(key(e.file));
    else if (!(e.state === "error" || (e.state === "done" && e.partial))) {
      duplicates.push(key(e.file));
      return e;
    }
    return again(e, file);
  });
  const fresh = [...chosen.values()].filter((f) => {
    const m = metas.get(key(f));
    const fresh = m && freshness(m);
    if (fresh === "current") duplicates.push(key(f));
    else if (fresh === "older" || fresh === "unknown") updates.push(key(f));
    return fresh !== "current";
  });
  const added = fresh
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((file) => {
      const m = metas.get(key(file)) as Partial<SavedMeta> | undefined;
      return Object.freeze({
        file,
        state: "waiting" as const,
        read: 0,
        header: undefined,
        report: undefined,
        partial: false,
        failure: undefined,
        failureKind: undefined,
        region: text(m?.region),
        version: text(m?.version),
        kept: undefined,
        savedAt: undefined,
        stale: undefined,
      });
    });
  return { entries: [...kept, ...added], duplicates, updates };
}

// Whether a file's report can be shown as it is: read to the end, or still being read.
export const settled = (e: Entry) =>
  e.state === "waiting" ||
  e.state === "reading" ||
  (e.state === "done" && !e.partial);

// Opens a saved report (opened, made from meta): in the place of the same file when reading it again failed or
// stopped, so the earlier report stays available; after the open files otherwise.
export function openSavedIn(
  entries: readonly Entry[],
  meta: Pick<SavedMeta, "id">,
  opened: Entry,
): readonly Entry[] {
  const at = entries.findIndex((e) => fileKey(e.file) === meta.id);
  if (at < 0) return [...entries, opened];
  return settled(entries[at] as Entry)
    ? entries
    : entries.map((e, i) => (i === at ? opened : e));
}
