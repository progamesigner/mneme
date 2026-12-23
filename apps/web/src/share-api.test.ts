import { MAX_BLOB_BYTES } from "@review/api/protocol";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { apiServer } from "../../api/test/harness";
import { freshRateWindow, RATE_TEST_TIMEOUT } from "../../api/test/rate-window";
import { buildReport } from "./report";
import {
  decodeShare,
  encodeShare,
  importShareKey,
  SHARE_FORMAT,
  sharePayload,
  sharePlaintext,
} from "./share";
import {
  deleteShare,
  fetchShare,
  ShareApiError,
  type ShareApiErrorKind,
  uploadShare,
} from "./share-api";
import { syntheticLog } from "./synthetic-log";

// The client runs against the real Worker and cloudflare.config.ts, and every request it sends is recorded on the way.
const server = apiServer();

type Sent = Readonly<{
  url: string;
  method: string;
  headers: [string, string][];
  body: Uint8Array<ArrayBuffer>;
}>;
const sent: Sent[] = [];
let origin = "";
let client = 0;

beforeAll(async () => {
  origin = (await server.listen()).url.origin;
}, 60_000);
afterAll(() => server.close());
afterEach(() => {
  vi.unstubAllGlobals();
});

const record = () => {
  sent.length = 0;
  // Each test is its own client, so the upload limit per IP does not carry over between tests.
  const ip = `198.51.100.${++client}`;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const request = new Request(new URL(input, origin), init);
    sent.push({
      url: request.url,
      method: request.method,
      headers: [...request.headers],
      body: new Uint8Array(await request.clone().arrayBuffer()),
    });
    const body = sent.at(-1)?.body;
    return server.request(request.url, {
      method: request.method,
      headers: {
        ...Object.fromEntries(request.headers),
        "CF-Connecting-IP": ip,
      },
      body: request.method === "POST" ? (body ?? null) : null,
    });
  });
};

const encoder = new TextEncoder();
const contains = (haystack: Uint8Array, needle: Uint8Array) => {
  if (needle.length === 0) return true;
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++)
      if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
};
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );

const kindOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ShareApiError) return error.kind;
    throw error;
  }
  return "no error";
};

// Requests to the local Worker runtime take up to a second each.
const SLOW = 30_000;

const report = buildReport([encoder.encode(syntheticLog())]);

test(
  "a share travels to the server and back as ciphertext only: no request carries the report or the key",
  async () => {
    record();
    const payload = sharePayload(report, { kind: "file" }, true);
    const { blob, key } = await encodeShare(payload);
    const plaintext = await sharePlaintext(blob, await importShareKey(key));

    const uploaded = await uploadShare(blob, 7);
    expect(uploaded.id.startsWith("7-")).toBe(true);
    const {
      blob: fetched,
      createdAt,
      expiresAt,
    } = await fetchShare(uploaded.id);
    expect(fetched).toEqual(blob);
    expect(expiresAt).toBe(Date.parse(uploaded.expiresAt));
    expect(Math.abs((createdAt ?? 0) - Date.now())).toBeLessThan(60_000);
    expect(await decodeShare(fetched, await importShareKey(key))).toStrictEqual(
      payload,
    );
    expect(await kindOf(deleteShare(uploaded.id, "A".repeat(43)))).toBe(
      "wrong-token",
    );
    await deleteShare(uploaded.id, uploaded.deleteToken);
    expect(await kindOf(fetchShare(uploaded.id))).toBe("not-found");

    expect(sent.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
      "POST /api/share",
      `GET /api/share/${uploaded.id}`,
      `DELETE /api/share/${uploaded.id}`,
      `DELETE /api/share/${uploaded.id}`,
      `GET /api/share/${uploaded.id}`,
    ]);
    // What a request could leak: the key as text and as bytes, the report as JSON, and the names in it.
    const names = Object.values(report.names);
    expect(names.length).toBeGreaterThan(0);
    const secrets = [
      encoder.encode(key),
      fromBase64Url(key),
      encoder.encode(plaintext),
      encoder.encode(plaintext.slice(0, 64)),
      encoder.encode(JSON.stringify(report.names)),
      ...names.map((name) => encoder.encode(name)),
    ];
    // The search finds each of them where they do occur.
    const leaked = new Uint8Array([
      ...encoder.encode(`${key}${plaintext}`),
      ...fromBase64Url(key),
    ]);
    for (const secret of secrets) expect(contains(leaked, secret)).toBe(true);
    for (const request of sent) {
      expect(request.url).not.toContain("#");
      const text = encoder.encode(
        `${request.url}\n${request.headers.map(([k, v]) => `${k}: ${v}`).join("\n")}`,
      );
      for (const secret of secrets) {
        expect(contains(text, secret)).toBe(false);
        expect(contains(request.body, secret)).toBe(false);
      }
      // The only body ever sent is the encrypted blob itself.
      if (request.method === "POST") expect(request.body).toEqual(blob);
      else expect(request.body).toHaveLength(0);
      expect(request.headers.some(([k]) => k === "cookie")).toBe(false);
    }
  },
  SLOW,
);

test(
  "the server's error codes arrive as typed errors",
  async () => {
    record();
    const notShare = new Uint8Array(100);
    expect(await kindOf(uploadShare(notShare, 30))).toBe("bad-blob");
    expect(await kindOf(fetchShare("90-AAAAAAAAAAAAAAAAAAAAAA"))).toBe(
      "not-found",
    );
    expect(
      await kindOf(deleteShare("90-AAAAAAAAAAAAAAAAAAAAAA", "A".repeat(43))),
    ).toBe("not-found");
    expect(sent).toHaveLength(3);
  },
  SLOW,
);

test(
  "uploads past the limit are refused by the server",
  async () => {
    record();
    const { blob } = await encodeShare(
      sharePayload(report, { kind: "file" }, false),
    );
    await freshRateWindow();
    for (let i = 0; i < 5; i++) await uploadShare(blob, 30);
    expect(await kindOf(uploadShare(blob, 30))).toBe("rate-limited");
  },
  RATE_TEST_TIMEOUT,
);

test(
  "bad input fails before any request is sent",
  async () => {
    record();
    const kinds: (ShareApiErrorKind | string)[] = [
      await kindOf(uploadShare(new Uint8Array(MAX_BLOB_BYTES + 1), 30)),
      await kindOf(fetchShare("../share")),
      await kindOf(fetchShare("30-AAAAAAAAAAAAAAAAAAAAAA/x")),
      await kindOf(deleteShare("30-AAAAAAAAAAAAAAAAAAAAAA", "short")),
    ];
    expect(kinds).toEqual([
      "too-large",
      "not-found",
      "not-found",
      "missing-token",
    ]);
    expect(sent).toHaveLength(0);
  },
  SLOW,
);

test("a dropped connection and a foreign answer get their own kinds", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
  expect(await kindOf(fetchShare("30-AAAAAAAAAAAAAAAAAAAAAA"))).toBe("offline");
  vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
  expect(await kindOf(fetchShare("30-AAAAAAAAAAAAAAAAAAAAAA"))).toBe(
    "unexpected",
  );
  vi.stubGlobal("fetch", async () =>
    Response.json({ id: "x" }, { status: 201 }),
  );
  expect(await kindOf(uploadShare(new Uint8Array(60), 30))).toBe("unexpected");
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: "made-up" }, { status: 400 }),
  );
  expect(await kindOf(fetchShare("30-AAAAAAAAAAAAAAAAAAAAAA"))).toBe(
    "unexpected",
  );
});

test.each([
  ["7.3", 1],
  ["7.4", SHARE_FORMAT],
] as const)(
  "the server accepts the share format the page writes for %s",
  async (version, format) => {
    record();
    const { blob } = await encodeShare(
      sharePayload(
        report,
        { kind: "file" },
        false,
        undefined,
        undefined,
        version,
      ),
    );
    expect(blob[4]).toBe(format);
    await expect(uploadShare(blob, 90)).resolves.toMatchObject({
      id: expect.stringMatching(/^90-/),
    });
  },
  SLOW,
);
