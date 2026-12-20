import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

// Builds and serves the Worker with the real cloudflare.config.ts and vite.config.ts in production mode, the way it is
// deployed: static files with their _headers and _redirects, and only /api/* sent to the Worker first. A stand-in
// page replaces the built site, so the tests do not need `npm run build` first; site is another folder to serve.
// The Cloudflare Vite plugin always writes to <root>/.cloudflare/output, where `cf deploy --prebuilt` reads, so each
// server builds under its own root, whose cloudflare.config.ts only re-exports the real one.
// The server runs in its own process: Miniflare calls the global fetch, which tests replace to record requests.
// Tests replace the global fetch to record what the page sends; requests to the server itself use the real one.
const send = globalThis.fetch;

export function apiServer(site = "test/site") {
  const api = new URL("..", import.meta.url).pathname;
  const root = mkdtempSync(join(tmpdir(), "mneme-api-"));
  writeFileSync(
    join(root, "cloudflare.config.ts"),
    `export { default } from ${JSON.stringify(`${api}cloudflare.config.ts`)};\n`,
  );
  let child: ChildProcess | undefined;
  return {
    async listen() {
      child = spawn(
        process.execPath,
        [
          new URL("serve.ts", import.meta.url).pathname,
          root,
          resolve(api, site),
        ],
        {
          cwd: api,
          // Miniflare lists running Workers by name in a registry shared by every local Worker; keep this one apart.
          env: {
            ...process.env,
            CLOUDFLARE_DEV_REGISTRY_PATH: join(root, "dev-registry"),
          },
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
      const exited = once(child, "exit").then(([code]) => {
        throw new Error(`the server stopped before listening (exit ${code})`);
      });
      const lines = createInterface({
        input: child.stdout as NodeJS.ReadableStream,
      });
      const listening = (async () => {
        for await (const line of lines)
          if (line.startsWith("http")) return new URL(line);
        throw new Error("the server printed no URL");
      })();
      return { url: await Promise.race([listening, exited]) };
    },
    request: (url: string, init?: RequestInit) => send(url, init),
    async close() {
      if (child && child.exitCode === null) {
        const exit = once(child, "exit");
        child.kill();
        await exit;
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
}
