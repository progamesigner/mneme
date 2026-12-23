import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  type ApiErrorCode,
  DELETE_TOKEN,
  MAX_BLOB_BYTES,
  RETENTION_DAYS,
  SHARE_CREATED_HEADER,
  SHARE_EXPIRES_HEADER,
  SHARE_ID,
  type UploadResult,
} from "../src/protocol";
import { freshRateWindow, RATE_TEST_TIMEOUT } from "./rate-window";

// These tests run inside the Workers runtime with the real cloudflare.config.ts (@cloudflare/vitest-plugin) and call
// the Worker directly. Its static files are routed only in front of it, so site.test.ts checks those over HTTP.

type StoredObject = {
  key: string;
  customMetadata?: Record<string, string>;
  arrayBuffer(): Promise<ArrayBuffer>;
};
type Bucket = {
  get(key: string): Promise<StoredObject | null>;
  put(
    key: string,
    value: Uint8Array,
    options: { customMetadata: Record<string, string> },
  ): Promise<unknown>;
  list(): Promise<{ objects: { key: string }[] }>;
  delete(keys: string[]): Promise<void>;
};
const bucket = async () => (env as unknown as { SHARES: Bucket }).SHARES;
const origin = "https://mneme.example";
const request = (url: string, init?: RequestInit) =>
  exports.default.fetch(url, init);

// Every console call the Worker makes while a test runs.
let logs: unknown[][] = [];
// Storage lasts for the whole file, so tests empty the bucket instead and use their own client IPs.
beforeEach(async () => {
  const shares = await bucket();
  const keys = (await shares.list()).objects.map((object) => object.key);
  if (keys.length > 0) await shares.delete(keys);
  logs = [];
  for (const method of [
    "debug",
    "error",
    "info",
    "log",
    "trace",
    "warn",
  ] as const)
    vi.spyOn(console, method).mockImplementation((...args) => {
      logs.push(args);
    });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const DAY = 86_400_000;
const HEADER_BYTES = 33;
const TAG_BYTES = 16;

// A blob that starts like share format 1: magic, format byte, IV, key check and a tag's worth of "ciphertext".
const shareBlob = (bytes = HEADER_BYTES + TAG_BYTES + 100, format = 1) => {
  const blob = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i++) blob[i] = (i * 31 + 7) & 0xff;
  blob.set([0x4d, 0x4e, 0x45, 0x4d, format]);
  return blob;
};

let ipCounter = 0;
const nextIp = () => `203.0.113.${++ipCounter}`;

const upload = (
  body: BodyInit | null,
  {
    query = "",
    ip = nextIp(),
    headers = {},
  }: { query?: string; ip?: string; headers?: Record<string, string> } = {},
) =>
  request(`${origin}/api/share${query}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "CF-Connecting-IP": ip,
      ...headers,
    },
    body,
  });

const read = (id: string) => request(`${origin}/api/share/${id}`);

const remove = (id: string, token?: string) =>
  request(`${origin}/api/share/${id}`, {
    method: "DELETE",
    headers: token === undefined ? {} : { Authorization: `Bearer ${token}` },
  });

const uploaded = async (blob = shareBlob(), query = "") => {
  const response = await upload(blob, { query });
  expect(response.status).toBe(201);
  return (await response.json()) as UploadResult;
};

const expectError = async (
  response: Response,
  status: number,
  code: ApiErrorCode,
) => {
  expect(response.status).toBe(status);
  expect(response.headers.get("Content-Type")).toBe(
    "application/json; charset=utf-8",
  );
  expect(await response.json()).toStrictEqual({ error: code });
  expectApiHeaders(response);
};

const expectApiHeaders = (response: Response) => {
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe(
    "same-origin",
  );
  expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
};

test.each(RETENTION_DAYS)(
  "an upload kept for %i days is stored under its prefix, expires on time and reads back",
  async (days) => {
    const blob = shareBlob(5000);
    const before = Date.now();
    const response = await upload(blob, { query: `?retention=${days}` });
    const after = Date.now();
    expect(response.status).toBe(201);
    expectApiHeaders(response);
    const result = (await response.json()) as UploadResult;
    expect(Object.keys(result).sort()).toStrictEqual([
      "deleteToken",
      "expiresAt",
      "id",
    ]);
    expect(result.id).toMatch(SHARE_ID);
    expect(result.id.startsWith(`${days}-`)).toBe(true);
    expect(result.deleteToken).toMatch(DELETE_TOKEN);
    const expires = Date.parse(result.expiresAt);
    expect(expires).toBeGreaterThanOrEqual(before + days * DAY);
    expect(expires).toBeLessThanOrEqual(after + days * DAY);

    const random = result.id.slice(result.id.indexOf("-") + 1);
    const stored = await (await bucket()).get(`${days}d/${random}`);
    expect(stored).not.toBeNull();
    expect(
      new Uint8Array(await (stored as StoredObject).arrayBuffer()),
    ).toEqual(blob);
    // Only a hash of the delete token is stored.
    const metadata = (stored as StoredObject).customMetadata ?? {};
    expect(metadata["expires"]).toBe(String(expires));
    expect(JSON.stringify(metadata)).not.toContain(result.deleteToken);

    const got = await read(result.id);
    expect(got.status).toBe(200);
    expectApiHeaders(got);
    expect(got.headers.get("Content-Type")).toBe("application/octet-stream");
    // A blob opened directly in a tab downloads under a fixed name; the page's fetch reads it all the same.
    expect(got.headers.get("Content-Disposition")).toBe(
      'attachment; filename="share.bin"',
    );
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(blob);
    // The viewer shows when the share was made and until when it can be read.
    expect(got.headers.get(SHARE_EXPIRES_HEADER)).toBe(result.expiresAt);
    const created = Date.parse(got.headers.get(SHARE_CREATED_HEADER) ?? "");
    expect(created).toBeGreaterThanOrEqual(before - 1000);
    expect(created).toBeLessThanOrEqual(after + 1000);
  },
);

test("retention defaults to 30 days and refuses any other value", async () => {
  const result = await uploaded();
  expect(result.id.startsWith("30-")).toBe(true);
  for (const query of ["?retention=14", "?retention=abc", "?retention="]) {
    await expectError(
      await upload(shareBlob(), { query }),
      400,
      "bad-retention",
    );
  }
});

test("ids and tokens are new for every upload", async () => {
  const a = await uploaded();
  const b = await uploaded();
  expect(a.id).not.toBe(b.id);
  expect(a.deleteToken).not.toBe(b.deleteToken);
});

test("a share past its expiry reads as missing even while the object is still stored", async () => {
  const shares = await bucket();
  const blob = shareBlob();
  await shares.put("7d/AAAAAAAAAAAAAAAAAAAAAA", blob, {
    customMetadata: { expires: String(Date.now() - 1000), deleteHash: "" },
  });
  await shares.put("7d/BBBBBBBBBBBBBBBBBBBBBB", blob, {
    customMetadata: { expires: String(Date.now() + DAY), deleteHash: "" },
  });
  await expectError(await read("7-AAAAAAAAAAAAAAAAAAAAAA"), 404, "not-found");
  expect((await read("7-BBBBBBBBBBBBBBBBBBBBBB")).status).toBe(200);
  // An object without expiry metadata was not written by this Worker; it is not served either.
  await shares.put("7d/CCCCCCCCCCCCCCCCCCCCCC", blob, { customMetadata: {} });
  await expectError(await read("7-CCCCCCCCCCCCCCCCCCCCCC"), 404, "not-found");
});

test("missing shares, malformed ids and other paths are not found", async () => {
  await expectError(await read("30-AAAAAAAAAAAAAAAAAAAAAA"), 404, "not-found");
  for (const id of [
    "14-AAAAAAAAAAAAAAAAAAAAAA",
    "30-AAAAAAAAAAAAAAAAAAAAA",
    "30-AAAAAAAAAAAAAAAAAAAAAAA",
    "30-AAAAAAAAAAAAAAAAAAAAA%2F",
    "30d%2FAAAAAAAAAAAAAAAAAAAAAA",
  ]) {
    await expectError(await read(id), 404, "not-found");
  }
  await expectError(await request(`${origin}/api/other`), 404, "not-found");
  await expectError(
    await request(`${origin}/api/share/30-AAAAAAAAAAAAAAAAAAAAAA/x`),
    404,
    "not-found",
  );
});

test("delete needs the share's own token", async () => {
  const result = await uploaded();
  const other = await uploaded();
  await expectError(await remove(result.id), 401, "missing-token");
  await expectError(await remove(result.id, "short"), 401, "missing-token");
  await expectError(
    await remove(result.id, other.deleteToken),
    403,
    "wrong-token",
  );
  // A token one character off is still wrong.
  const flipped =
    result.deleteToken.slice(0, -1) +
    (result.deleteToken.endsWith("A") ? "B" : "A");
  await expectError(await remove(result.id, flipped), 403, "wrong-token");
  expect((await read(result.id)).status).toBe(200);

  const deleted = await remove(result.id, result.deleteToken);
  expect(deleted.status).toBe(204);
  expectApiHeaders(deleted);
  await expectError(await read(result.id), 404, "not-found");
  await expectError(
    await remove(result.id, result.deleteToken),
    404,
    "not-found",
  );
  expect((await read(other.id)).status).toBe(200);
});

test("an expired share cannot be deleted either: it is already gone", async () => {
  const shares = await bucket();
  await shares.put("90d/AAAAAAAAAAAAAAAAAAAAAA", shareBlob(), {
    customMetadata: { expires: String(Date.now() - 1), deleteHash: "x" },
  });
  await expectError(
    await remove("90-AAAAAAAAAAAAAAAAAAAAAA", "A".repeat(43)),
    404,
    "not-found",
  );
});

test("a body over 8 MiB is refused, whether or not its length is declared", async () => {
  expect((await upload(shareBlob(MAX_BLOB_BYTES))).status).toBe(201);
  await expectError(
    await upload(shareBlob(MAX_BLOB_BYTES + 1)),
    413,
    "too-large",
  );
  // Sent in chunks with no Content-Length: the Worker stops reading once it passes the limit.
  const chunk = shareBlob(1024 * 1024);
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent > MAX_BLOB_BYTES) controller.close();
      else {
        controller.enqueue(chunk);
        sent += chunk.length;
      }
    },
  });
  const response = await request(`${origin}/api/share`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "CF-Connecting-IP": nextIp(),
    },
    body: stream,
    duplex: "half",
  } as RequestInit);
  await expectError(response, 413, "too-large");
  expect((await (await bucket()).list()).objects).toHaveLength(1);
});

test("a body that is not a share blob is refused", async () => {
  const badMagic = shareBlob();
  badMagic[0] = 0x4e;
  await expectError(await upload(badMagic), 400, "bad-blob");
  await expectError(await upload(shareBlob(undefined, 0)), 400, "bad-blob");
  await expectError(await upload(shareBlob(undefined, 3)), 400, "bad-blob");
  await expectError(
    await upload(shareBlob(HEADER_BYTES + TAG_BYTES - 1)),
    400,
    "bad-blob",
  );
  await expectError(await upload(new Uint8Array(0)), 400, "bad-blob");
  expect((await upload(shareBlob(HEADER_BYTES + TAG_BYTES))).status).toBe(201);
  expect((await (await bucket()).list()).objects).toHaveLength(1);
});

test("a blob of either share format is stored", async () => {
  for (const format of [1, 2])
    expect((await upload(shareBlob(undefined, format))).status).toBe(201);
});

test("uploads must be sent as application/octet-stream", async () => {
  for (const type of ["text/plain", "application/json", ""]) {
    await expectError(
      await upload(shareBlob(), { headers: { "Content-Type": type } }),
      415,
      "bad-content-type",
    );
  }
});

test(
  "each client IP may upload five times a minute; reads and other IPs are not held back",
  async () => {
    await freshRateWindow();
    const ip = nextIp();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const response = await upload(shareBlob(), { ip });
      expect(response.status).toBe(201);
      ids.push(((await response.json()) as UploadResult).id);
    }
    await expectError(await upload(shareBlob(), { ip }), 429, "rate-limited");
    // Refused uploads count too, so bad requests cannot be sent without limit.
    await expectError(
      await upload(new Uint8Array(0), { ip }),
      429,
      "rate-limited",
    );
    expect((await upload(shareBlob(), { ip: nextIp() })).status).toBe(201);
    for (const id of ids) expect((await read(id)).status).toBe(200);
  },
  RATE_TEST_TIMEOUT,
);

const fillLimit = async (ip: string) => {
  for (let i = 0; i < 5; i++)
    expect((await upload(shareBlob(), { ip })).status).toBe(201);
};

test(
  "IPv6 clients share one limit per /64 network, however the address is written",
  async () => {
    await freshRateWindow();
    await fillLimit("2001:db8:a:1::1");
    for (const ip of [
      "2001:db8:a:1::1",
      "2001:db8:a:1:ffff:ffff:ffff:ffff",
      "2001:0DB8:000A:0001:0:0:0:2",
      "2001:db8:a:1:0:0:0:0",
    ])
      await expectError(await upload(shareBlob(), { ip }), 429, "rate-limited");
    for (const ip of ["2001:db8:a:2::1", "2001:db8:a::", "2001:db8:b:1::1"])
      expect((await upload(shareBlob(), { ip })).status).toBe(201);
  },
  RATE_TEST_TIMEOUT,
);

test(
  "IPv4 clients are limited per address, even next to each other",
  async () => {
    await freshRateWindow();
    await fillLimit("198.51.100.10");
    await expectError(
      await upload(shareBlob(), { ip: "198.51.100.10" }),
      429,
      "rate-limited",
    );
    for (const ip of ["198.51.100.11", "198.51.100.9"])
      expect((await upload(shareBlob(), { ip })).status).toBe(201);
  },
  RATE_TEST_TIMEOUT,
);

test("an upload without the client's address is refused, not counted under one shared key", async () => {
  for (const headers of [
    {},
    { "CF-Connecting-IP": "" },
    // Headers any client can set say nothing about who sent the request.
    { "X-Forwarded-For": "203.0.113.200", "X-Real-IP": "203.0.113.200" },
  ])
    await expectError(
      await request(`${origin}/api/share`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", ...headers },
        body: shareBlob(),
      }),
      403,
      "no-client-address",
    );
  expect((await (await bucket()).list()).objects).toHaveLength(0);
});

test("other methods are refused and CORS is never granted", async () => {
  const result = await uploaded();
  for (const [path, method, allow] of [
    ["/api/share", "GET", "POST"],
    ["/api/share", "PUT", "POST"],
    ["/api/share", "OPTIONS", "POST"],
    [`/api/share/${result.id}`, "POST", "GET, DELETE"],
    [`/api/share/${result.id}`, "PUT", "GET, DELETE"],
    [`/api/share/${result.id}`, "OPTIONS", "GET, DELETE"],
  ] as const) {
    const response = await request(`${origin}${path}`, {
      method,
      headers: {
        Origin: "https://elsewhere.example",
        "Access-Control-Request-Method": "POST",
      },
    });
    expect(response.headers.get("Allow")).toBe(allow);
    await expectError(response, 405, "method-not-allowed");
  }
});

test("uploads and deletes from another site are refused", async () => {
  await expectError(
    await upload(shareBlob(), {
      headers: { Origin: "https://elsewhere.example" },
    }),
    403,
    "cross-origin",
  );
  expect(
    (await upload(shareBlob(), { headers: { Origin: origin } })).status,
  ).toBe(201);
  const result = await uploaded();
  const response = await request(`${origin}/api/share/${result.id}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${result.deleteToken}`,
      Origin: "https://elsewhere.example",
    },
  });
  await expectError(response, 403, "cross-origin");
  expect((await read(result.id)).status).toBe(200);
});

test("the Worker logs nothing: no body, token or IP", async () => {
  const ip = nextIp();
  const result = await uploaded();
  await upload(shareBlob(), { ip });
  await read(result.id);
  await remove(result.id, "B".repeat(43));
  await remove(result.id, result.deleteToken);
  await upload(new Uint8Array(10), { ip });
  const logged = JSON.stringify(logs);
  expect(logged).not.toContain(result.deleteToken);
  expect(logged).not.toContain(ip);
  expect(logs).toStrictEqual([]);
});
