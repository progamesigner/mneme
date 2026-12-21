import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { contentSecurityPolicy, withPolicy } from "../../web/src/csp";
import { apiServer } from "./harness";

// The built site's routing files (apps/web/public), served by the real cloudflare.config.ts beside a stand-in page.
// The build writes the page's policy into _headers; withPolicy does the same here.
const site = mkdtempSync(join(tmpdir(), "mneme-site-"));
const PAGE =
  "<!doctype html><title>stand-in app</title><script>document.title += '';</script>";
writeFileSync(join(site, "index.html"), PAGE);
writeFileSync(join(site, "sw.js"), "// stand-in service worker\n");
const publicDir = new URL("../../web/public/", import.meta.url).pathname;
cpSync(join(publicDir, "_redirects"), join(site, "_redirects"));
writeFileSync(
  join(site, "_headers"),
  withPolicy(readFileSync(join(publicDir, "_headers"), "utf8"), PAGE),
);
const POLICY = contentSecurityPolicy(PAGE);
const server = apiServer(site);

let origin = "";
beforeAll(async () => {
  origin = (await server.listen()).url.origin;
}, 60_000);
afterAll(async () => {
  await server.close();
  rmSync(site, { recursive: true, force: true });
});

const get = (path: string) => server.request(`${origin}${path}`);

test("a share link's page and a report's address are the app, never cached, and send no referrer", async () => {
  for (const path of [
    "/s/30-AbCdEfGhIjKlMnOpQrStUv",
    "/s/7-AAAAAAAAAAAAAAAAAAAAAA/",
    "/s/not-an-id",
    "/r/abcdefghij",
    "/r/sample/2/3/p4",
    "/r/abcdefghij+bcdefghijk/1/1",
  ]) {
    const page = await get(path);
    expect(page.status).toBe(200);
    expect(page.headers.get("Content-Type")).toContain("text/html");
    expect(await page.text()).toBe(PAGE);
    expect(page.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(page.headers.get("Cache-Control")).toBe("no-cache");
  }
});

test("the home page sends no referrer either, and other unknown paths stay not found", async () => {
  const home = await get("/");
  expect(home.status).toBe(200);
  expect(home.headers.get("Referrer-Policy")).toBe("no-referrer");
  await home.arrayBuffer();
  const missing = await get("/no-such-page");
  expect(missing.status).toBe(404);
  await missing.arrayBuffer();
});

test("the page, its file name and a share link's page all carry the content security policy", async () => {
  for (const path of ["/", "/index.html", "/s/30-AbCdEfGhIjKlMnOpQrStUv"]) {
    const page = await get(path);
    expect(page.headers.get("Content-Security-Policy"), path).toBe(POLICY);
    await page.arrayBuffer();
  }
});

test("the page, a share link's page and the service worker forbid content-type sniffing", async () => {
  for (const path of ["/", "/s/30-AbCdEfGhIjKlMnOpQrStUv", "/sw.js"]) {
    const page = await get(path);
    expect(page.status, path).toBe(200);
    expect(page.headers.get("X-Content-Type-Options"), path).toBe("nosniff");
    await page.arrayBuffer();
  }
});

test("the share API is still answered by the Worker, not by the page", async () => {
  const api = await get("/api/share/30-AAAAAAAAAAAAAAAAAAAAAA");
  expect(api.status).toBe(404);
  expect(await api.json()).toStrictEqual({ error: "not-found" });
});
