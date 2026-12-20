import { cloudflare } from "@cloudflare/vite-plugin";
import { createBuilder, type InlineConfig, preview } from "vite";

// Run by harness.ts in its own process: builds the Worker under root with the static files in site, serves the
// build, and prints its URL once it answers.
const [root = "", site = ""] = process.argv.slice(2);
// vite.config.ts with no debugger port: servers starting together would pick the same free port and all but one
// would fail every request with EADDRINUSE.
const config: InlineConfig = {
  root,
  configFile: false,
  publicDir: site,
  plugins: [cloudflare({ inspectorPort: false })],
  logLevel: "warn",
};
await (await createBuilder(config)).buildApp();
const server = await preview({
  ...config,
  preview: { host: "127.0.0.1", port: 0 },
});
const url = server.resolvedUrls?.local[0] ?? "";
// The Workers runtime finishes starting on the first request, which can take seconds; ready means it has answered.
await (await fetch(url)).arrayBuffer();
process.stdout.write(`${url}\n`);
