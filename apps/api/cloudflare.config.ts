import { bindings, defineConfig } from "cf/config";

import * as entrypoint from "./src/index" with { type: "cf-worker" };

const PRODUCTION_MODES: ReadonlySet<string | undefined> = new Set([
  undefined,
  "production",
  "development",
  "test",
]);

// Logs never leave the browser. The Worker only stores and serves encrypted share blobs under /api/.
export default defineConfig(({ mode, isPreview }) => {
  // Branch previews (--mode preview) are the same Worker with their own bucket and rate limit counters, so a preview
  // never touches real shares. Never deploy that mode: production would then use them. Vite's own defaults
  // (production for builds, development for cf dev, test in Vitest) are production; any other mode is refused, so a
  // mistyped one cannot fall back to the production bucket.
  const preview = mode === "preview" || isPreview;
  if (!preview && !PRODUCTION_MODES.has(mode))
    throw new Error(
      `Unknown mode "${mode}": use --mode preview, or none for production.`,
    );
  return {
    worker: {
      name: "mneme",
      compatibilityDate: "2026-10-16",
      entrypoint,
      workersDev: false,
      previewUrls: true,
      // Previews off on the real domain: a branch never answers on a subdomain of it.
      domains: preview
        ? []
        : [{ hostname: "mneme.0x148.com", production: true, previews: false }],
      assets: { runWorkerFirst: ["/api/*"] },
      env: {
        SHARES: bindings.r2({ name: preview ? "mneme-preview" : "mneme" }),
        // Five uploads per minute per client IP, counted in each Cloudflare location.
        UPLOADS: bindings.rateLimit({
          namespace: preview ? "1482" : "1481",
          simple: { limit: 5, period: 60 },
        }),
      },
    },
  };
});
