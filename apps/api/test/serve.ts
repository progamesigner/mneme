import { createBuilder, type InlineConfig, preview } from "vite";

// Run by harness.ts in its own process: builds the Worker under root with the static files in site, serves the
// build, and prints its URL once it answers.
const [root = "", site = ""] = process.argv.slice(2);
const config: InlineConfig = {
  root,
  configFile: new URL("../vite.config.ts", import.meta.url).pathname,
  publicDir: site,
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
