import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { type MyShare, openShares, useMyShares } from "./my-shares";
import { ShareApiError } from "./share-api";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 19, 12);
const share = (n: number, change: Partial<MyShare> = {}): MyShare => ({
  id: `30-${String(n).padStart(22, "A")}`,
  key: "K".repeat(43),
  deleteToken: String(n).padStart(43, "T"),
  scope: "window",
  label: `Pull ${n}`,
  names: false,
  retention: 30,
  createdAt: NOW - n * DAY,
  expiresAt: NOW + (30 - n) * DAY,
  ...change,
});

// The API as the page calls it, with each delete recorded and answered by answer().
function api(answer: (id: string) => Error | undefined = () => undefined) {
  const deleted: [string, string][] = [];
  return {
    deleted,
    deleteShare: async (id: string, token: string) => {
      deleted.push([id, token]);
      const error = answer(id);
      if (error) throw error;
    },
  };
}

const setup = async (
  shares: MyShare[],
  server = api(),
  factory = new IDBFactory(),
) => {
  const store = await openShares(factory);
  for (const s of shares) await store.add(s);
  const state = useMyShares(
    () => openShares(factory),
    server,
    () => NOW,
  );
  await settled(state);
  return { state, server, store, factory };
};
const settled = async (state: ReturnType<typeof useMyShares>) => {
  for (let i = 0; i < 20 && state.status.value === "loading"; i++)
    await new Promise((done) => setTimeout(done, 5));
  await new Promise((done) => setTimeout(done, 5));
};

test("shares are kept in this browser with everything needed to copy and delete them, newest first", async () => {
  const { state } = await setup([share(3), share(1), share(2)]);
  expect(state.status.value).toBe("ready");
  expect(state.list.value.map((s) => s.label)).toEqual([
    "Pull 1",
    "Pull 2",
    "Pull 3",
  ]);
  expect(state.list.value[0]).toStrictEqual(share(1));
  expect(await state.add(share(0))).toBe(true);
  expect(state.list.value[0]?.label).toBe("Pull 0");
});

test("deleting a share deletes it on the server with its token, then from the list", async () => {
  const { state, server } = await setup([share(1), share(2)]);
  expect(await state.remove(share(1).id)).toBeUndefined();
  expect(server.deleted).toEqual([[share(1).id, share(1).deleteToken]]);
  expect(state.list.value.map((s) => s.id)).toEqual([share(2).id]);
});

test("a share the server no longer has is removed from the list too", async () => {
  const { state } = await setup(
    [share(1)],
    api(() => new ShareApiError("not-found", "gone")),
  );
  expect(await state.remove(share(1).id)).toBeUndefined();
  expect(state.list.value).toEqual([]);
});

test("when the server cannot be reached the share stays listed, and the reason is given", async () => {
  const { state } = await setup(
    [share(1)],
    api(() => new ShareApiError("offline", "no network")),
  );
  expect(await state.remove(share(1).id)).toBe("offline");
  expect(state.list.value.map((s) => s.id)).toEqual([share(1).id]);
  const other = await setup(
    [share(1)],
    api(() => new ShareApiError("server-error", "boom")),
  );
  expect(await other.state.remove(share(1).id)).toBe("failed");
  expect(other.state.list.value).toHaveLength(1);
});

test("an expired share is removed without asking the server, which no longer has it", async () => {
  const expired = share(5, { expiresAt: NOW - 1 });
  const { state, server } = await setup([expired, share(1)]);
  expect(state.expired(expired)).toBe(true);
  expect(state.expired(share(1))).toBe(false);
  expect(await state.remove(expired.id)).toBeUndefined();
  expect(server.deleted).toEqual([]);
  expect(state.list.value.map((s) => s.id)).toEqual([share(1).id]);
});

test("delete all deletes each share and keeps only those the server could not delete", async () => {
  const { state, server } = await setup(
    [share(1), share(2), share(3), share(4, { expiresAt: NOW - DAY })],
    api((id) =>
      id === share(2).id
        ? new ShareApiError("offline", "no network")
        : id === share(3).id
          ? new ShareApiError("not-found", "gone")
          : undefined,
    ),
  );
  expect(await state.clear()).toStrictEqual({ failed: 1, problem: "offline" });
  expect(server.deleted.map(([id]) => id).sort()).toEqual(
    [share(1).id, share(2).id, share(3).id].sort(),
  );
  expect(state.list.value.map((s) => s.id)).toEqual([share(2).id]);
});

test("another tab sees a share added or deleted here", async () => {
  const factory = new IDBFactory();
  const a = await setup([share(1)], api(), factory);
  const b = await setup([], api(), factory);
  await a.state.add(share(2));
  await settled(b.state);
  expect(b.state.list.value.map((s) => s.id).sort()).toEqual(
    [share(1).id, share(2).id].sort(),
  );
  await b.state.remove(share(1).id);
  await settled(a.state);
  expect(a.state.list.value.map((s) => s.id)).toEqual([share(2).id]);
  a.state.dispose();
  b.state.dispose();
});

test("without IndexedDB the list is unavailable and adding says so, without throwing", async () => {
  const state = useMyShares(
    () => openShares(undefined),
    api(),
    () => NOW,
  );
  await settled(state);
  expect(state.status.value).toBe("unavailable");
  expect(await state.add(share(1))).toBe(false);
  expect(state.list.value).toEqual([]);
});

test("records in a shape this page does not know are left out of the list", async () => {
  const { store, factory } = await setup([share(1)]);
  await store.add({ id: "junk" } as unknown as MyShare);
  const state = useMyShares(
    () => openShares(factory),
    api(),
    () => NOW,
  );
  await settled(state);
  expect(state.list.value.map((s) => s.id)).toEqual([share(1).id]);
});
