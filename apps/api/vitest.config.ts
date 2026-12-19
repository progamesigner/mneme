import { defineConfig } from "vitest/config";

// Starting the Worker runtime takes several seconds.
export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 60_000 },
});
