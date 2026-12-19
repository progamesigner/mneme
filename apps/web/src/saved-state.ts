import { ref, shallowRef } from "vue";
import { ANALYSIS_VERSION } from "./analysis-version";
import { type Entry, fileKey, type Kept } from "./entry";
import type { ActorReport, Report } from "./report";
import {
  failureOf,
  grownFrom,
  HEAD_BYTES,
  readable,
  type SavedBody,
  type SavedMeta,
  type SavedStore,
} from "./saved";
import { APP_VERSION } from "./version";

// Tabs of this site tell each other to read the list again after a change.
const CHANNEL = "mneme-saved";

// The page's view of the saved reports. Every call settles without throwing: saving is a convenience, and a
// failure to save or to list must never stop a log from being read or shown.
// blocked: an older page in another tab holds the store; closed: a newer page in another tab upgraded it.
export function useSaved(
  open: (onClosed: () => void, onBlocked: () => void) => Promise<SavedStore>,
  now: () => number = Date.now,
) {
  const status = ref<
    "loading" | "ready" | "unavailable" | "blocked" | "closed"
  >("loading");
  const list = shallowRef<readonly SavedMeta[]>([]);
  const channel =
    typeof BroadcastChannel === "function"
      ? new BroadcastChannel(CHANNEL)
      : undefined;
  const store = open(
    () => {
      status.value = "closed";
    },
    () => {
      if (status.value === "loading") status.value = "blocked";
    },
  ).then(
    (s) => {
      status.value = "ready";
      return s;
    },
    () => {
      status.value = "unavailable";
      return undefined;
    },
  );
  const refresh = async () => {
    try {
      const s = await store;
      if (s) list.value = Object.freeze(await s.list());
    } catch {
      list.value = [];
    }
  };
  const changed = async () => {
    await refresh();
    channel?.postMessage("changed");
  };
  if (channel) channel.onmessage = () => void refresh();
  void refresh();

  // Saves a finished report; a partial one (reading stopped or still going) is not saved and gives undefined.
  // head hashes the log's first bytes (HEAD_BYTES in saved.ts) so an earlier read of the same growing log is replaced.
  async function keep(
    entry: Entry,
    actors: ActorReport,
    head: (bytes: number) => Promise<string>,
  ): Promise<Kept | undefined> {
    const { report, header } = entry;
    if (entry.state !== "done" || entry.partial || !report || !header)
      return undefined;
    const s = await store;
    if (!s) return "unavailable";
    // Hashing needs a secure page (HTTPS or localhost); without it the report is saved with no fingerprint
    // and replaces nothing.
    const fingerprint = await head(Math.min(entry.file.size, HEAD_BYTES)).catch(
      () => "",
    );
    const meta: SavedMeta = {
      id: fileKey(entry.file),
      name: entry.file.name,
      size: entry.file.size,
      lastModified: entry.file.lastModified,
      region: entry.region,
      version: entry.version,
      header,
      readAt: now(),
      app: APP_VERSION,
      analysis: ANALYSIS_VERSION,
      fights: report.windows.filter((w) => w.status === "summary").length,
      head: fingerprint,
    };
    try {
      const replaces = fingerprint
        ? await grownFrom(meta, (await s.list()).filter(readable), head)
        : [];
      await s.save(meta, { actors }, replaces);
    } catch (error) {
      return failureOf(error);
    }
    await changed();
    return "saved";
  }
  // The report, or why it could not be read.
  async function load(id: string): Promise<SavedBody | Kept | undefined> {
    const s = await store;
    if (!s) return "unavailable";
    try {
      const body = await s.load(id);
      // A body from another version of the page, which this one cannot number.
      if (body && body.actors?.kind !== "actors") return "failed";
      return body;
    } catch (error) {
      return failureOf(error);
    }
  }
  const write = async (task: (s: SavedStore) => Promise<void>) => {
    const s = await store;
    if (!s) return false;
    try {
      await task(s);
    } catch {
      return false;
    }
    await changed();
    return true;
  };
  return {
    status,
    list,
    keep,
    load,
    update: (id: string, change: Pick<Entry, "region" | "version">) =>
      write((s) => s.update(id, change)),
    remove: (id: string) => write((s) => s.remove(id)),
    clear: () => write((s) => s.clear()),
    dispose: () => channel?.close(),
  };
}

// A file list entry for a saved report, numbered for the open files (numberReport): finished, with the region and
// version the player set, and the analysis version that made it when that is not the current one.
export const entryOf = (meta: SavedMeta, report: Report): Entry =>
  Object.freeze({
    file: Object.freeze({
      name: meta.name,
      size: meta.size,
      lastModified: meta.lastModified,
    }),
    state: "done",
    read: meta.size,
    header: meta.header,
    report,
    partial: false,
    failure: undefined,
    failureKind: undefined,
    region: meta.region,
    version: meta.version,
    kept: "saved",
    savedAt: meta.readAt,
    stale: meta.analysis === ANALYSIS_VERSION ? undefined : meta.analysis,
  });
