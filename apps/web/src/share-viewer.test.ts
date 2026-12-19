import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { apiServer } from "../../api/test/harness";
import { ANALYSIS_VERSION } from "./analysis-version";
import { buildReport } from "./report";
import type { SliceScope } from "./report-slice";
import { importShareKey, sharePlaintext } from "./share";
import {
  createShare,
  openShare,
  shareEntry,
  shareLocation,
} from "./share-flow";
import { localViews, reportViews } from "./slice-views";
import { syntheticLog } from "./synthetic-log";

// The whole way a share travels: a report read here, the share button, the link, and the viewer page opening it,
// against the real Worker (cloudflare.config.ts run locally). Every request on the way is recorded.
const server = await apiServer();
let origin = "";
beforeAll(async () => {
  origin = (await server.listen()).url.origin;
}, 60_000);
afterAll(() => server.close());
afterEach(() => {
  vi.unstubAllGlobals();
});

type Sent = Readonly<{ url: string; headers: string; body: Uint8Array }>;
let client = 0;
const record = () => {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const request = new Request(new URL(input, origin), init);
    const body = new Uint8Array(await request.clone().arrayBuffer());
    sent.push({
      url: request.url,
      headers: JSON.stringify([...request.headers]),
      body,
    });
    return server.request(request.url, {
      method: request.method,
      // Each upload comes from its own client, so the per-IP upload limit does not interfere.
      headers: {
        ...Object.fromEntries(request.headers),
        "CF-Connecting-IP": `198.51.100.${++client}`,
      },
      body: request.method === "POST" ? body : null,
    });
  });
  return sent;
};

const encoder = new TextEncoder();
const contains = (haystack: Uint8Array, needle: Uint8Array) => {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++)
      if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
};

const report = buildReport([encoder.encode(syntheticLog())]);
const pull = report.windows.find((w) => w.status === "summary");
const scopes: SliceScope[] = [
  { kind: "file" },
  { kind: "window", windowId: pull?.windowId ?? -1 },
];

test.each(
  scopes.flatMap((scope) => [true, false].map((names) => ({ scope, names }))),
)(
  "the viewer shows the same pulls as the local page: $scope.kind, names $names",
  async ({ scope, names }) => {
    const sent = record();
    const made = await createShare(
      {
        report,
        scope,
        names,
        retention: 7,
        analysisVersion: ANALYSIS_VERSION,
        ...(scope.kind === "window" ? { pullNumber: 4 } : {}),
        label: "label",
        origin,
      },
      { paint: async () => {} },
    );
    expect(made.ok).toBe(true);
    if (!made.ok) return;

    // The viewer page has only the link.
    const url = new URL(made.link);
    const place = shareLocation(url);
    expect(place).toBeDefined();
    if (!place) return;
    const opened = await openShare(place.id, place.key);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.payload.names).toBe(names);
    expect(opened.payload.scope).toStrictEqual(scope);
    expect(opened.payload.pullNumber).toBe(
      scope.kind === "window" ? 4 : undefined,
    );
    expect(opened.expiresAt).toBe(made.share.expiresAt);
    const shared = shareEntry(opened.payload).report;
    if (!shared) return;
    const viewed = reportViews(shared);
    expect(viewed.length).toBeGreaterThan(0);
    expect(viewed).toEqual(localViews(report, scope, names, shared));

    // No request carries the key, the report or a name.
    const plaintext = await sharePlaintext(
      sent[0]?.body as Uint8Array<ArrayBuffer>,
      await importShareKey(place.key),
    );
    const secrets = [
      encoder.encode(place.key),
      Uint8Array.from(
        atob(place.key.replaceAll("-", "+").replaceAll("_", "/")),
        (c) => c.charCodeAt(0),
      ),
      encoder.encode(plaintext),
      encoder.encode(plaintext.slice(0, 64)),
      ...Object.values(report.names).map((n) => encoder.encode(n)),
    ];
    expect(sent.map((r) => new URL(r.url).pathname)).toEqual([
      "/api/share",
      `/api/share/${place.id}`,
    ]);
    for (const r of sent) {
      expect(r.url).not.toContain("#");
      for (const secret of secrets) {
        expect(contains(encoder.encode(r.url), secret)).toBe(false);
        expect(contains(encoder.encode(r.headers), secret)).toBe(false);
        expect(contains(r.body, secret)).toBe(false);
      }
    }
    // The same search finds the key where it is: in the link.
    expect(contains(encoder.encode(made.link), encoder.encode(place.key))).toBe(
      true,
    );
    await server.request(`${origin}/api/share/${place.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${made.share.deleteToken}` },
    });
  },
  60_000,
);
