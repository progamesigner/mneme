import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { apiServer } from "./harness";

// The built site's routing files (apps/web/public), served by the real wrangler.jsonc beside a stand-in page.
const site = mkdtempSync(join(tmpdir(), "mneme-site-"));
const PAGE = "<!doctype html><title>stand-in app</title>";
writeFileSync(join(site, "index.html"), PAGE);
const publicDir = new URL("../../web/public/", import.meta.url).pathname;
for (const file of ["_headers", "_redirects"])
  cpSync(join(publicDir, file), join(site, file));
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

test("a share link's page is the app, never cached, and sends no referrer", async () => {
  for (const path of [
    "/s/30-AbCdEfGhIjKlMnOpQrStUv",
    "/s/7-AAAAAAAAAAAAAAAAAAAAAA/",
    "/s/not-an-id",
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

test("the share API is still answered by the Worker, not by the page", async () => {
  const api = await get("/api/share/30-AAAAAAAAAAAAAAAAAAAAAA");
  expect(api.status).toBe(404);
  expect(await api.json()).toStrictEqual({ error: "not-found" });
});
