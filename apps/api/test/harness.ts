import { createTestHarness, experimental_readRawConfig } from "wrangler";

// Runs the Worker locally with the real wrangler.jsonc: its bindings, rate limit and /api/* routing. A stand-in page
// replaces the built site, so the tests do not need `npm run build` first; site is another folder to serve instead.
export function apiServer(site = "apps/api/test/site") {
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
          assets: { ...assets, directory: site },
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

// The local rate limiter resets its counters on each wall-clock minute, so a test that counts
// uploads waits for a new minute unless most of the current one is left.
export const RATE_TEST_TIMEOUT = 120_000;
export const freshRateWindow = async () => {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 45_000) await new Promise((done) => setTimeout(done, left + 100));
};
