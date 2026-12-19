import { createHash } from "node:crypto";

// Build-time only (vite.config.ts and tests). The sites other than Mneme's own that the page may contact: XIVAPI's
// icon server (icons.ts). requests.test.ts holds the page's code to this list, and the policy holds the browser to it.
export const OTHER_ORIGINS = ["https://v2.xivapi.com"] as const;

const INLINE = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g;

// The page's content security policy: only Mneme's own files run or load, plus icons from XIVAPI, and the inline
// scripts of html (index.html as built) by their hash.
export function contentSecurityPolicy(html: string): string {
  const hashes = [...html.matchAll(INLINE)].map(
    (m) =>
      `'sha256-${createHash("sha256")
        .update(m[1] ?? "")
        .digest("base64")}'`,
  );
  return [
    "default-src 'self'",
    ["script-src 'self'", ...hashes].join(" "),
    ["img-src 'self'", ...OTHER_ORIGINS].join(" "),
    ["connect-src 'self'", ...OTHER_ORIGINS].join(" "),
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

// Adds the policy to the rule for every path (/*) of a Cloudflare _headers file, which has no policy of its own.
export function withPolicy(headers: string, html: string): string {
  const rule = /^\/\*\n/m;
  if (!rule.test(headers) || /^\s+Content-Security-Policy:/m.test(headers))
    throw Error("_headers needs one /* rule and no policy of its own");
  return headers.replace(
    rule,
    `/*\n  Content-Security-Policy: ${contentSecurityPolicy(html)}\n`,
  );
}
