import type { LogHeader } from "@review/source-act";
import { ANALYSIS_VERSION } from "./analysis-version";
import type { Game } from "./detect";
import type { ActorReport } from "./report";

// Finished reports kept in this browser's IndexedDB; never the log itself, and nothing leaves the browser.
// The list reads only the small details; a report (several MB) is read when it is opened.
const DB = "mneme";
const DB_VERSION = 1;
const META = "meta";
const REPORTS = "reports";

// What the list shows of a saved report. region and version are the player's choices, as on the file list.
export type SavedMeta = Readonly<{
  id: string;
  name: string;
  size: number;
  lastModified: number;
  region: string;
  version: string;
  // The guess made when the log was read; reports saved before guesses have none and ask for the version.
  guess?: Game | undefined;
  header: LogHeader;
  readAt: number;
  // The app build and the analysis version that computed the report.
  app: string;
  analysis: number;
  fights: number;
  // SHA-256 (hex) of the file's first HEAD_BYTES bytes, or all of it when shorter; tells a grown log from another.
  head: string;
  // The random name in the report's address (route.ts). Reports saved before addresses get one when first listed.
  ref?: string;
  // What the home page lists; reports saved before it have none and show their fight count only.
  summary?: SavedSummary;
}>;
// Zone names in order of first visit, pulls of fights with a boss, clears, the lowest boss HP share left at a wipe,
// and when the first pull started.
export type SavedSummary = Readonly<{
  zones: readonly string[];
  pulls: number;
  clears: number;
  bestWipe: number | undefined;
  startMs: number | undefined;
}>;
// The report by actor id, so it can be numbered after whatever files are open (numberReport).
export type SavedBody = Readonly<{ actors: ActorReport }>;

export const HEAD_BYTES = 64 << 10;

export type SavedStore = Readonly<{
  list(): Promise<SavedMeta[]>;
  load(id: string): Promise<SavedBody | undefined>;
  // Saves the report and deletes the saved reports in replaces, together.
  save(
    meta: SavedMeta,
    body: SavedBody,
    replaces?: readonly string[],
  ): Promise<void>;
  update(
    id: string,
    change: Partial<Pick<SavedMeta, "region" | "version">>,
  ): Promise<void>;
  // Gives a report saved before addresses its ref; one that has a ref (from another tab) keeps it.
  adopt(id: string, ref: string): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}>;

const isText = (v: unknown) => typeof v === "string";
const isCount = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const maybeText = (v: unknown) => v === undefined || isText(v);
// Whether this page can read a saved report's details; the header is not covered by ANALYSIS_VERSION, so another
// version of the page could store it in a shape this one does not know. Extra fields are allowed.
export function readable(meta: unknown): meta is SavedMeta {
  const m = meta as Partial<Record<keyof SavedMeta, unknown>> | undefined;
  const h = m?.header as Partial<Record<keyof LogHeader, unknown>> | undefined;
  return (
    typeof m === "object" &&
    m !== null &&
    (["id", "name", "region", "version", "app", "head"] as const).every((k) =>
      isText(m[k]),
    ) &&
    (["size", "lastModified", "readAt", "analysis", "fights"] as const).every(
      (k) => isCount(m[k]),
    ) &&
    typeof h === "object" &&
    h !== null &&
    isCount(h.records) &&
    isCount(h.invalid) &&
    maybeText(h.plugin) &&
    maybeText(h.language) &&
    maybeText(h.region)
  );
}

// The summary when it has the shape this page writes, else undefined.
export function summaryOf(meta: SavedMeta): SavedSummary | undefined {
  const s = meta.summary as
    | Partial<Record<keyof SavedSummary, unknown>>
    | undefined;
  const maybeCount = (v: unknown) => v === undefined || isCount(v);
  return typeof s === "object" &&
    s !== null &&
    Array.isArray(s.zones) &&
    s.zones.every(isText) &&
    isCount(s.pulls) &&
    isCount(s.clears) &&
    maybeCount(s.bestWipe) &&
    maybeCount(s.startMs)
    ? (s as SavedSummary)
    : undefined;
}

// older: an earlier analysis made it, so reading the log again updates it. newer: this page is an old tab.
// unknown: its details are in a shape this page cannot read. Only a current report can be opened.
export const freshness = (
  meta: SavedMeta,
  current = ANALYSIS_VERSION,
): "current" | "older" | "newer" | "unknown" =>
  !readable(meta)
    ? "unknown"
    : meta.analysis === current
      ? "current"
      : meta.analysis < current
        ? "older"
        : "newer";

// The saved reports a new read replaces as earlier reads of the same log that has grown since: the same name, not
// larger, and the same first bytes. head gives the new file's hash over its first n bytes (n up to HEAD_BYTES).
export async function grownFrom(
  meta: Pick<SavedMeta, "id" | "name" | "size">,
  saved: readonly SavedMeta[],
  head: (bytes: number) => Promise<string>,
): Promise<string[]> {
  const out: string[] = [];
  for (const old of saved) {
    if (old.id === meta.id || old.name !== meta.name || old.size > meta.size)
      continue;
    if (old.head === (await head(Math.min(old.size, HEAD_BYTES))))
      out.push(old.id);
  }
  return out;
}

// SHA-256 (hex) of a file's first bytes.
export const headOf = (file: Blob) => async (bytes: number) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        await file.slice(0, bytes).arrayBuffer(),
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");

// quota: the browser's storage for this site is full. unavailable: storage is off (private window, blocked
// site data, or another tab upgraded the store).
export function failureOf(error: unknown): "quota" | "unavailable" | "failed" {
  const name = error instanceof Error ? error.name : "";
  if (name === "QuotaExceededError") return "quota";
  if (
    name === "UnavailableError" ||
    name === "InvalidStateError" ||
    name === "SecurityError" ||
    name === "VersionError"
  )
    return "unavailable";
  return "failed";
}

const unavailable = (message: string) =>
  Object.assign(new Error(message), { name: "UnavailableError" });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? unavailable("aborted"));
    tx.onerror = (event) => event.preventDefault();
  });
const result = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

// Opens the store; onClosed runs when a newer page upgrades it or the browser closes it, after which calls fail.
// blocked: an older page in another tab still has the store open.
export function openSaved(
  factory: IDBFactory | undefined,
  onClosed?: () => void,
  onBlocked?: () => void,
): Promise<SavedStore> {
  return new Promise((resolve, reject) => {
    if (!factory) return reject(unavailable("no IndexedDB"));
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DB, DB_VERSION);
    } catch (error) {
      return reject(error);
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META))
        db.createObjectStore(META, { keyPath: "id" });
      if (!db.objectStoreNames.contains(REPORTS)) db.createObjectStore(REPORTS);
    };
    request.onblocked = () => onBlocked?.();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        db.close();
        onClosed?.();
      };
      db.onversionchange = close;
      db.onclose = close;
      const tx = (mode: IDBTransactionMode) => {
        if (closed) throw unavailable("closed");
        return db.transaction([META, REPORTS], mode);
      };
      resolve({
        async list() {
          const all = (await result(
            tx("readonly").objectStore(META).getAll(),
          )) as SavedMeta[];
          return all.sort((a, b) => b.readAt - a.readAt);
        },
        async load(id) {
          return (await result(tx("readonly").objectStore(REPORTS).get(id))) as
            | SavedBody
            | undefined;
        },
        async save(meta, body, replaces = []) {
          const t = tx("readwrite");
          for (const id of replaces) {
            t.objectStore(META).delete(id);
            t.objectStore(REPORTS).delete(id);
          }
          t.objectStore(REPORTS).put(body, meta.id);
          t.objectStore(META).put(meta);
          await done(t);
        },
        async update(id, change) {
          const t = tx("readwrite");
          const store = t.objectStore(META);
          const get = store.get(id);
          get.onsuccess = () => {
            if (get.result) store.put({ ...get.result, ...change });
          };
          await done(t);
        },
        async adopt(id, ref) {
          const t = tx("readwrite");
          const store = t.objectStore(META);
          const get = store.get(id);
          get.onsuccess = () => {
            if (get.result && !isText(get.result.ref))
              store.put({ ...get.result, ref });
          };
          await done(t);
        },
        async remove(id) {
          const t = tx("readwrite");
          t.objectStore(META).delete(id);
          t.objectStore(REPORTS).delete(id);
          await done(t);
        },
        async clear() {
          const t = tx("readwrite");
          t.objectStore(META).clear();
          t.objectStore(REPORTS).clear();
          await done(t);
        },
      });
    };
  });
}
