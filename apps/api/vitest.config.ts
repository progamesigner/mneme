import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Starting the Worker runtime takes several seconds.
const test = { testTimeout: 30_000, hookTimeout: 60_000 };

export default defineConfig({
  test: {
    projects: [
      {
        // The share API, inside the Workers runtime with the real cloudflare.config.ts in its test mode (production).
        plugins: [cloudflareTest({ config: true, remoteBindings: false })],
        test: { ...test, name: "worker", include: ["test/share-api.test.ts"] },
      },
      {
        // The config itself, and the deployed site served over HTTP (harness.ts).
        test: {
          ...test,
          name: "node",
          include: ["test/*.test.ts"],
          exclude: ["test/share-api.test.ts"],
        },
      },
    ],
  },
});
