import type { RetentionDays } from "@review/api/protocol";
import { ref, shallowRef } from "vue";
import type { deleteShare } from "./share-api";
import { type SharingProblem, sharingProblem } from "./share-flow";

// The shares made in this browser, kept in this browser's IndexedDB so they can be copied again and deleted: the
// delete token exists nowhere else. A database of its own, so saved reports (saved.ts) keep their version.
const DB = "mneme-shares";
const DB_VERSION = 1;
const STORE = "shares";
// Tabs of this site tell each other to read the list again after a change.
const CHANNEL = "mneme-shares";

export type MyShare = Readonly<{
  id: string;
  // The link's key; with the id it makes the link again.
  key: string;
  deleteToken: string;
  scope: "file" | "window";
  // What was shared, as the page named it then: a pull or a file.
  label: string;
  names: boolean;
  retention: RetentionDays;
  // Epoch ms.
  createdAt: number;
  expiresAt: number;
}>;

export type SharesStore = Readonly<{
  list(): Promise<unknown[]>;
  add(share: MyShare): Promise<void>;
  remove(id: string): Promise<void>;
}>;

const isText = (v: unknown) => typeof v === "string";
const isTime = (v: unknown) => typeof v === "number" && Number.isFinite(v);
// Another version of the page could store a share in a shape this one does not know; such a record is not listed.
export function readableShare(value: unknown): value is MyShare {
  const s = value as Partial<Record<keyof MyShare, unknown>> | null;
  return (
    typeof s === "object" &&
    s !== null &&
    (["id", "key", "deleteToken", "label"] as const).every((k) =>
      isText(s[k]),
    ) &&
    (s.scope === "file" || s.scope === "window") &&
    typeof s.names === "boolean" &&
    (s.retention === 7 || s.retention === 30 || s.retention === 90) &&
    isTime(s.createdAt) &&
    isTime(s.expiresAt)
  );
}

const unavailable = (message: string) =>
  Object.assign(new Error(message), { name: "UnavailableError" });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? unavailable("aborted"));
    tx.onerror = (event) => event.preventDefault();
  });

export function openShares(
  factory: IDBFactory | undefined,
): Promise<SharesStore> {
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
      if (!db.objectStoreNames.contains(STORE))
        db.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      let closed = false;
      db.onversionchange = () => {
        closed = true;
        db.close();
      };
      const tx = (mode: IDBTransactionMode) => {
        if (closed) throw unavailable("closed");
        return db.transaction(STORE, mode);
      };
      resolve({
        list: () =>
          new Promise((done, fail) => {
            const get = tx("readonly").objectStore(STORE).getAll();
            get.onsuccess = () => done(get.result);
            get.onerror = () => fail(get.error);
          }),
        async add(share) {
          const t = tx("readwrite");
          t.objectStore(STORE).put(share);
          await done(t);
        },
        async remove(id) {
          const t = tx("readwrite");
          t.objectStore(STORE).delete(id);
          await done(t);
        },
      });
    };
  });
}

// The page's view of the shares made here. Every call settles without throwing. Deleting asks the server first and
// removes the share from the list once the server has deleted it or no longer has it; an expired share is gone from
// the server already, so it is only removed from the list.
export function useMyShares(
  open: () => Promise<SharesStore>,
  api: { deleteShare: typeof deleteShare },
  now: () => number = Date.now,
) {
  const status = ref<"loading" | "ready" | "unavailable">("loading");
  const list = shallowRef<readonly MyShare[]>([]);
  const channel =
    typeof BroadcastChannel === "function"
      ? new BroadcastChannel(CHANNEL)
      : undefined;
  const store = open().then(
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
      if (!s) return;
      list.value = Object.freeze(
        (await s.list())
          .filter(readableShare)
          .sort((a, b) => b.createdAt - a.createdAt),
      );
    } catch {
      list.value = [];
    }
  };
  if (channel) channel.onmessage = () => void refresh();
  void refresh();
  const write = async (task: (s: SharesStore) => Promise<void>) => {
    const s = await store;
    if (!s) return false;
    try {
      await task(s);
    } catch {
      return false;
    }
    await refresh();
    channel?.postMessage("changed");
    return true;
  };
  const expired = (share: MyShare) => share.expiresAt <= now();

  async function remove(id: string): Promise<SharingProblem | undefined> {
    const share = list.value.find((s) => s.id === id);
    if (share && !expired(share))
      try {
        await api.deleteShare(share.id, share.deleteToken);
      } catch (error) {
        const problem = sharingProblem(error);
        if (problem !== "not-found") return problem;
      }
    return (await write((s) => s.remove(id))) ? undefined : "storage";
  }
  // Deletes every share; those the server could not delete stay listed, and the first reason is given.
  async function clear() {
    const problems: SharingProblem[] = [];
    for (const share of list.value) {
      const problem = await remove(share.id);
      if (problem) problems.push(problem);
    }
    return { failed: problems.length, problem: problems[0] };
  }
  return {
    status,
    list,
    expired,
    add: (share: MyShare) => write((s) => s.add(share)),
    remove,
    clear,
    dispose: () => channel?.close(),
  };
}
