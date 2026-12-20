import { type ConfigContext, loadAndParseConfig } from "@cloudflare/config";
import { expect, test } from "vitest";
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

const configPath = new URL("../cloudflare.config.ts", import.meta.url).pathname;
const config = async (ctx: ConfigContext) =>
  (await loadAndParseConfig(configPath, ctx)).config.worker;
type Worker = NonNullable<Awaited<ReturnType<typeof config>>>;
const binding = (w: Worker, name: string) =>
  w.env?.[name] as { name?: string; namespace?: string } | undefined;

test("branch previews use their own bucket and rate limit counters, and no domain", async () => {
  const production = await config({ isPreview: false, mode: undefined });
  const preview = await config({ isPreview: false, mode: "preview" });
  if (!production || !preview)
    throw new Error("no Worker in cloudflare.config.ts");
  expect(preview.name).toBe(production.name);
  const bucket = (w: Worker) => binding(w, "SHARES")?.name;
  const counters = (w: Worker) => binding(w, "UPLOADS")?.namespace;
  expect(bucket(production)).toBeTruthy();
  expect(bucket(preview)).toBeTruthy();
  expect(bucket(preview)).not.toBe(bucket(production));
  expect(counters(preview)).not.toBe(counters(production));
  expect(preview.domains ?? []).toStrictEqual([]);
  expect(binding(preview, "UPLOADS")).toStrictEqual({
    ...binding(production, "UPLOADS"),
    namespace: counters(preview),
  });
  expect(preview.assets).toStrictEqual(production.assets);
  expect(production.assets?.runWorkerFirst).toStrictEqual(["/api/*"]);
  // A plain hostname leaves previews on the domain to the API's default; say no outright.
  for (const domain of production.domains ?? [])
    expect(domain).toMatchObject({ production: true, previews: false });
});

test("a Worker Preview build without a mode still gets the preview bucket", async () => {
  const preview = await config({ isPreview: false, mode: "preview" });
  const workerPreview = await config({ isPreview: true, mode: undefined });
  expect(workerPreview).toStrictEqual(preview);
});

test("Vite's default modes are production, and a mistyped mode is refused", async () => {
  // A build or deploy without --mode runs in Vite's production mode, cf dev in development, Vitest in test.
  const production = await config({ isPreview: false, mode: undefined });
  for (const mode of ["production", "development", "test"])
    expect(await config({ isPreview: false, mode }), mode).toStrictEqual(
      production,
    );
  await expect(config({ isPreview: false, mode: "previw" })).rejects.toThrow(
    /Unknown mode "previw"/,
  );
});
