import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

// Runs after `npm run build` (npm run test:built, the last step of npm run check) on the files that get deployed.
const DIST = new URL("../dist/", import.meta.url);
const INLINE = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g;

// The browser runs an inline script only when the policy names its hash, so the hash must come from the page as
// built: this hashes the built page's inline scripts here, apart from csp.ts.
test("the built site's policy names the hash of every inline script in its page", () => {
  expect(existsSync(DIST), "run npm run build first").toBe(true);
  const html = readFileSync(new URL("index.html", DIST), "utf8");
  const headers = readFileSync(new URL("_headers", DIST), "utf8");
  const scripts = [...html.matchAll(INLINE)].map((m) => m[1] ?? "");
  expect(scripts.length).toBeGreaterThan(0);
  const every = headers.match(/^\/\*\n(?: {2}.*\n)*/m)?.[0] ?? "";
  const policy = every.match(/^ {2}Content-Security-Policy: (.*)$/m)?.[1];
  const scriptSrc = policy
    ?.split(";")
    .map((d) => d.trim().split(/\s+/))
    .find(([name]) => name === "script-src");
  expect(scriptSrc).toEqual([
    "script-src",
    "'self'",
    ...scripts.map(
      (s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`,
    ),
  ]);
  expect(headers.match(/^ {2}Content-Security-Policy:/gm)?.length).toBe(1);
  expect(every).toMatch(/^ {2}X-Content-Type-Options: nosniff$/m);
});
