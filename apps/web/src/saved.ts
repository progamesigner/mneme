import type { LogHeader } from "@review/source-act";
import { ANALYSIS_VERSION } from "./analysis-version";
import type { Report } from "./report";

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
  header: LogHeader;
  readAt: number;
  // The app build and the analysis version that computed the report.
  app: string;
  analysis: number;
  fights: number;
}>;
// players maps actor ids to the numbers the report uses, so later files and other saved reports can match them.
export type SavedBody = Readonly<{
  report: Report;
  players: readonly (readonly [number, number])[];
}>;

export type SavedStore = Readonly<{
  list(): Promise<SavedMeta[]>;
  load(id: string): Promise<SavedBody | undefined>;
  save(meta: SavedMeta, body: SavedBody): Promise<void>;
  update(
    id: string,
    change: Partial<Pick<SavedMeta, "region" | "version">>,
  ): Promise<void>;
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
    (["id", "name", "region", "version", "app"] as const).every((k) =>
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

// The open files' player map with a saved report's added, or undefined when a player would get two numbers.
export function joinPlayers(
  open: readonly (readonly [number, number])[],
  saved: readonly (readonly [number, number])[],
): [number, number][] | undefined {
  const byActor = new Map(open);
  const byNumber = new Map(open.map(([actor, n]) => [n, actor]));
  for (const [actor, n] of saved) {
    const number = byActor.get(actor);
    const holder = byNumber.get(n);
    if (number !== undefined && number !== n) return undefined;
    if (holder !== undefined && holder !== actor) return undefined;
    byActor.set(actor, n);
    byNumber.set(n, actor);
  }
  return [...byActor];
}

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
        async save(meta, body) {
          const t = tx("readwrite");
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
