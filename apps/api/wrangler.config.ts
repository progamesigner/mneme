import { defineWranglerConfig } from "wrangler/experimental-config";

// cf builds this Worker with Wrangler; these are Wrangler's build settings, the same in every mode.
export default defineWranglerConfig({
  assetsDirectory: "../web/dist",
});
