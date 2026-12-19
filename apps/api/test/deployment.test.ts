import { expect, test } from "vitest";
import { unstable_readConfig } from "wrangler";
import { workbox } from "../../web/vite.config";

// The page's service worker must leave the share API to the network: a cached or substituted answer could show a
// deleted share, or the page where a blob was expected.
const apiUrls = ["/api/share", "/api/share/30-AAAAAAAAAAAAAAAAAAAAAA"].map(
  (path) => new URL(path, "https://mneme.example"),
);

test("navigations to /api/ are not answered with the cached page", () => {
  const denylist = workbox?.navigateFallbackDenylist ?? [];
  for (const url of apiUrls)
    expect(denylist.some((pattern) => pattern.test(url.pathname))).toBe(true);
  expect(denylist.some((pattern) => pattern.test("/"))).toBe(false);
});

test("a share link's page opens offline too: the cached page answers /s/ navigations", () => {
  const path = "/s/30-AAAAAAAAAAAAAAAAAAAAAA";
  expect(
    (workbox?.navigateFallbackDenylist ?? []).some((p) => p.test(path)),
  ).toBe(false);
  const allow = workbox?.navigateFallbackAllowlist;
  expect(allow === undefined || allow.some((p) => p.test(path))).toBe(true);
});

test("no runtime cache route matches /api/", () => {
  const routes = workbox?.runtimeCaching ?? [];
  expect(routes.length).toBeGreaterThan(0);
  for (const { urlPattern } of routes) {
    expect(typeof urlPattern).toBe("function");
    if (typeof urlPattern !== "function") continue;
    for (const url of apiUrls) {
      const request = new Request(url);
      const match = urlPattern({
        url,
        request,
        sameOrigin: true,
        event: new Event("fetch") as never,
      });
      expect(match).toBe(false);
    }
  }
});

const config = (env?: string) =>
  unstable_readConfig({
    config: new URL("../../../wrangler.jsonc", import.meta.url).pathname,
    ...(env === undefined ? {} : { env }),
  });

test("branch previews use their own bucket and rate limit counters, and no route", () => {
  const production = config();
  const preview = config("preview");
  expect(preview.name).toBe(production.name);
  const bucket = (c: typeof production) =>
    c.r2_buckets.find((b) => b.binding === "SHARES")?.bucket_name;
  const counters = (c: typeof production) =>
    c.ratelimits.find((r) => r.name === "UPLOADS")?.namespace_id;
  expect(bucket(production)).toBeTruthy();
  expect(bucket(preview)).toBeTruthy();
  expect(bucket(preview)).not.toBe(bucket(production));
  expect(counters(preview)).not.toBe(counters(production));
  expect(preview.routes).toStrictEqual([]);
  expect(preview.ratelimits).toStrictEqual(
    production.ratelimits.map((r) => ({
      ...r,
      namespace_id: counters(preview),
    })),
  );
  expect(preview.assets).toStrictEqual(production.assets);
  expect(production.assets?.run_worker_first).toStrictEqual(["/api/*"]);
});
