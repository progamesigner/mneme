import { afterEach, expect, test, vi } from "vitest";
import { ANALYSIS_VERSION } from "./analysis-version";
import { buildReport } from "./report";
import { encodeShare, ShareError, sharePayload } from "./share";
import { type FetchedShare, ShareApiError } from "./share-api";
import {
  createShare,
  openShare,
  preparedShares,
  prepareShare,
  shareEntry,
  shareLink,
  shareLocation,
  sharePlacePath,
  sharingProblem,
} from "./share-flow";
import { syntheticLog } from "./synthetic-log";

afterEach(() => {
  vi.unstubAllGlobals();
});

const report = buildReport([new TextEncoder().encode(syntheticLog())]);
const ID = "30-AbCdEfGhIjKlMnOpQrStUv";
const KEY = "k".repeat(43);

test("a share page is /s/<id>, and its key is the whole fragment", () => {
  expect(shareLocation({ pathname: `/s/${ID}`, hash: `#${KEY}` })).toEqual({
    id: ID,
    key: KEY,
  });
  expect(shareLocation({ pathname: `/s/${ID}/`, hash: "" })).toEqual({
    id: ID,
    key: "",
  });
  expect(shareLocation({ pathname: "/s/", hash: "#x" })).toEqual({
    id: "",
    key: "x",
  });
  expect(shareLocation({ pathname: "/", hash: `#${KEY}` })).toBeUndefined();
  expect(shareLocation({ pathname: "/sx/1", hash: "" })).toBeUndefined();
  expect(shareLink("https://mneme.example", ID, KEY)).toBe(
    `https://mneme.example/s/${ID}#${KEY}`,
  );
});

test("a place inside a share is /s/<id>/<fight>/<pull>/p<member>, and only numbers parse as one", () => {
  for (const at of [
    undefined,
    { fight: 1, pull: 7 },
    { fight: 2, pull: 40, member: 8 },
  ]) {
    const pathname = sharePlacePath(ID, at);
    expect(shareLocation({ pathname, hash: `#${KEY}` })).toEqual({
      id: ID,
      key: KEY,
      ...(at ? { at } : {}),
    });
  }
  expect(sharePlacePath(ID, { fight: 1, pull: 7 })).toBe(`/s/${ID}/1/7`);
  for (const bad of [
    "/1",
    "/1/x",
    "/0/1",
    "/1/1/8",
    "/1/1/p",
    "/1/1/p1/x",
    "/Gwen/1",
  ])
    expect(
      shareLocation({ pathname: `/s/${ID}${bad}`, hash: "" }),
    ).toBeUndefined();
});

// A share as the server would hand it back, and a fetch that answers with it.
const stored = async (
  payload = sharePayload(report, { kind: "file" }, false),
) => {
  const { blob, key } = await encodeShare(payload);
  const requests: string[] = [];
  const answer: FetchedShare = {
    blob,
    createdAt: Date.UTC(2026, 11, 18),
    expiresAt: Date.UTC(2027, 0, 17),
  };
  return {
    key,
    blob,
    requests,
    api: {
      fetchShare: async (id: string) => {
        requests.push(id);
        return answer;
      },
    },
  };
};

test("a share opens to its payload, with when it was made and when it expires", async () => {
  const s = await stored();
  const opened = await openShare(ID, s.key, s.api);
  expect(opened).toStrictEqual({
    ok: true,
    payload: sharePayload(report, { kind: "file" }, false),
    createdAt: Date.UTC(2026, 11, 18),
    expiresAt: Date.UTC(2027, 0, 17),
  });
  expect(s.requests).toEqual([ID]);
});

const problem = async (...args: Parameters<typeof openShare>) => {
  const opened = await openShare(...args);
  return opened.ok ? "opened" : opened.problem;
};

test("a link without a key, or with a cut or changed key, asks the server for nothing", async () => {
  const s = await stored();
  expect(await problem(ID, "", s.api)).toBe("missing-key");
  expect(await problem(ID, s.key.slice(1), s.api)).toBe("wrong-key");
  expect(await problem(ID, `${s.key}=`, s.api)).toBe("wrong-key");
  expect(s.requests).toEqual([]);
});

test("another share's key, a damaged blob and an unknown format each say what is wrong", async () => {
  const s = await stored();
  const other = await stored();
  expect(await problem(ID, other.key, s.api)).toBe("wrong-key");
  const broken = (change: (blob: Uint8Array) => void) => ({
    fetchShare: async () => {
      const blob = s.blob.slice();
      change(blob);
      return { blob, createdAt: undefined, expiresAt: undefined };
    },
  });
  expect(
    await problem(
      ID,
      s.key,
      broken((b) => {
        b[b.length - 1] = (b[b.length - 1] ?? 0) ^ 1;
      }),
    ),
  ).toBe("damaged");
  expect(
    await problem(
      ID,
      s.key,
      broken((b) => {
        b[0] = 0;
      }),
    ),
  ).toBe("unknown-format");
  expect(
    await problem(
      ID,
      s.key,
      broken((b) => {
        b[4] = 3;
      }),
    ),
  ).toBe("newer");
});

test("not found (deleted or expired), offline and an odd answer from the server are told apart", async () => {
  const failing = (error: Error) => ({
    fetchShare: async (): Promise<FetchedShare> => {
      throw error;
    },
  });
  expect(
    await problem(ID, KEY, failing(new ShareApiError("not-found", "x"))),
  ).toBe("not-found");
  expect(
    await problem(ID, KEY, failing(new ShareApiError("offline", "x"))),
  ).toBe("offline");
  expect(
    await problem(ID, KEY, failing(new ShareApiError("unexpected", "x"))),
  ).toBe("failed");
  expect(await problem(ID, KEY, failing(new TypeError("x")))).toBe("failed");
});

test("a page without Web Crypto (plain HTTP) says sharing is unsupported before any request", async () => {
  const s = await stored();
  vi.stubGlobal("crypto", {});
  expect(await problem(ID, s.key, s.api)).toBe("unsupported");
  expect(s.requests).toEqual([]);
});

test("a share from a newer analysis version is blocked; an older one opens and is marked", async () => {
  const newer = await stored({
    ...sharePayload(report, { kind: "file" }, true),
    analysisVersion: ANALYSIS_VERSION + 1,
  });
  expect(await problem(ID, newer.key, newer.api)).toBe("newer");
  const older = await stored(
    sharePayload(report, { kind: "file" }, true, ANALYSIS_VERSION - 1),
  );
  const opened = await openShare(ID, older.key, older.api);
  expect(opened.ok).toBe(true);
  if (!opened.ok) return;
  expect(shareEntry(opened.payload).stale).toBe(ANALYSIS_VERSION - 1);
});

test("a shared report shows as one finished file, with no file name", async () => {
  const payload = sharePayload(report, { kind: "file" }, true);
  const entry = shareEntry(payload);
  expect(entry.report).toBe(payload.report);
  expect(entry.state).toBe("done");
  expect(entry.partial).toBe(false);
  expect(entry.stale).toBeUndefined();
  expect(entry.file.name).toBe("");
});

test("every error a share can meet maps to a message", () => {
  const cases: [unknown, string][] = [
    [new ShareError("unsupported", ""), "unsupported"],
    [new ShareError("wrong-key", ""), "wrong-key"],
    [new ShareError("damaged", ""), "damaged"],
    [new ShareError("unknown-format", ""), "unknown-format"],
    [new ShareError("newer-format", ""), "newer"],
    [new ShareApiError("not-found", ""), "not-found"],
    [new ShareApiError("offline", ""), "offline"],
    [new ShareApiError("rate-limited", ""), "rate-limited"],
    [new ShareApiError("too-large", ""), "too-large"],
    [new ShareApiError("server-error", ""), "failed"],
    [new ShareApiError("bad-blob", ""), "failed"],
    [new ShareApiError("unexpected", ""), "failed"],
    [new ShareApiError("wrong-token", ""), "failed"],
    [new Error("?"), "failed"],
    ["?", "failed"],
  ];
  for (const [error, kind] of cases) expect(sharingProblem(error)).toBe(kind);
});

const upload = (error?: Error) => {
  const uploads: [Uint8Array, number][] = [];
  return {
    uploads,
    uploadShare: async (blob: Uint8Array<ArrayBuffer>, retention: number) => {
      uploads.push([blob, retention]);
      if (error) throw error;
      return {
        id: ID,
        deleteToken: "t".repeat(43),
        expiresAt: "2027-01-18T12:00:00.000Z",
      };
    },
  };
};
const options = {
  report,
  scope: { kind: "window", windowId: report.windows[0]?.windowId ?? 0 },
  names: false,
  retention: 7,
  analysisVersion: ANALYSIS_VERSION,
  label: "Pull 1",
  origin: "https://mneme.example",
} as const;

test("sharing waits for the page to paint, uploads only the blob, and gives the link and the record to keep", async () => {
  const api = upload();
  let painted = () => {};
  const paint = new Promise<void>((done) => {
    painted = done;
  });
  const pending = createShare(options, {
    ...api,
    paint: () => paint,
    now: () => Date.UTC(2026, 11, 19),
  });
  await new Promise((done) => setTimeout(done, 20));
  expect(api.uploads).toEqual([]);
  painted();
  const made = await pending;
  expect(made.ok).toBe(true);
  if (!made.ok) return;
  expect(api.uploads.map(([, days]) => days)).toEqual([7]);
  const { key } = made.share;
  expect(made.link).toBe(`https://mneme.example/s/${ID}#${key}`);
  expect(made.share).toStrictEqual({
    id: ID,
    key,
    deleteToken: "t".repeat(43),
    scope: "window",
    label: "Pull 1",
    names: false,
    retention: 7,
    createdAt: Date.UTC(2026, 11, 19),
    expiresAt: Date.parse("2027-01-18T12:00:00.000Z"),
  });
  // The uploaded blob opens with the link's key to the payload of the chosen scope and name mode.
  const [blob] = api.uploads[0] ?? [];
  const opened = await openShare(ID, key, {
    fetchShare: async () => ({
      blob: blob as Uint8Array<ArrayBuffer>,
      createdAt: undefined,
      expiresAt: undefined,
    }),
  });
  expect(opened.ok && opened.payload).toStrictEqual(
    sharePayload(report, options.scope, false),
  );
});

test("a share prepared to show its size is the one sent, with its key in the link", async () => {
  const api = upload();
  const prepared = await prepareShare(options);
  const made = await createShare(options, {
    ...api,
    paint: async () => {},
    prepared,
  });
  expect(made.ok && made.share.key).toBe(prepared.key);
  expect(api.uploads[0]?.[0]).toBe(prepared.blob);
  expect(prepared.blob.length).toBeGreaterThan(0);
});

test("a measured share is kept until it is sent; the next link gets its own key and data", async () => {
  const cache = preparedShares();
  const make = () => prepareShare(options);
  const first = await cache.get("pull|false", report, make);
  expect(await cache.get("pull|false", report, make)).toBe(first);
  // Another report under the same choice (another log read as file-0) is encrypted again.
  const other = buildReport([new TextEncoder().encode(syntheticLog())]);
  expect(await cache.get("pull|false", other, make)).not.toBe(first);
  const sent = await cache.get("pull|false", report, make);
  cache.sent(sent);
  const again = await cache.get("pull|false", report, make);
  expect(again).not.toBe(sent);
  expect(again.key).not.toBe(sent.key);
  expect(again.blob).not.toEqual(sent.blob);
});

test("a refused upload gives its reason and no link", async () => {
  for (const [error, kind] of [
    [new ShareApiError("rate-limited", ""), "rate-limited"],
    [new ShareApiError("too-large", ""), "too-large"],
    [new ShareApiError("offline", ""), "offline"],
  ] as const) {
    const made = await createShare(options, {
      ...upload(error),
      paint: async () => {},
    });
    expect(made).toStrictEqual({ ok: false, problem: kind });
  }
  vi.stubGlobal("crypto", {});
  const api = upload();
  expect(
    await createShare(options, { ...api, paint: async () => {} }),
  ).toStrictEqual({ ok: false, problem: "unsupported" });
  expect(api.uploads).toEqual([]);
});
