import { createTestHarness, experimental_readRawConfig } from "wrangler";

// Runs the Worker locally with the real wrangler.jsonc: its bindings, rate limit and /api/* routing. A stand-in page
// replaces the built site, so the tests do not need `npm run build` first.
export function apiServer() {
  const root = new URL("../../..", import.meta.url).pathname;
  const { rawConfig } = experimental_readRawConfig({
    config: `${root}wrangler.jsonc`,
  });
  const { env: _environments, assets, ...config } = rawConfig;
  const server = createTestHarness({
    root,
    workers: [
      {
        config: {
          ...config,
          assets: { ...assets, directory: "apps/api/test/site" },
        },
      },
    ],
  });
  // The harness takes undici's fetch types; the tests use the standard ones, which describe the same objects.
  const request = (url: string, init?: RequestInit) =>
    server.fetch(
      url,
      init as Parameters<typeof server.fetch>[1],
    ) as unknown as Promise<Response>;
  return Object.assign(server, { request });
}
