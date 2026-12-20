import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";

// Build-time only (vite.config.ts and tests). The sites other than Mneme's own that the page may contact: XIVAPI's
// icon server (icons.ts). requests.test.ts holds the page's code to this list, and the policy holds the browser to it.
export const OTHER_ORIGINS = ["https://v2.xivapi.com"] as const;

const INLINE = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g;

const hash = (text: string) =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

// The popover polyfill styles popovers from a stylesheet it constructs. A browser that has no popovers and cannot
// construct one (Safari 16.0 to 16.3) gets a <style> element instead. This runs the installed polyfill apart from the
// build, in a context with neither, and returns that element's text with cascade layers (Safari 16) and without.
export function popoverStyles(): string[] {
  const file = createRequire(import.meta.url).resolve(
    "@oddbird/popover-polyfill/fn",
  );
  const source = readFileSync(file, "utf8");
  return [true, false].map((layers) => {
    const module = { exports: {} as Record<string, unknown> };
    runInNewContext(source, {
      module,
      exports: module.exports,
      Event: class {},
      window: {},
      // CSS.escape leaves a layer name of letters, digits, - and _ as it is unless it starts like a number.
      CSS: {
        escape: (name: string) => {
          if (!/^(?!-?\d|-$)[\w-]+$/.test(name))
            throw Error(`cannot escape the layer name ${name}`);
          return name;
        },
      },
      CSSLayerBlockRule: layers ? class {} : undefined,
      Document: class {},
      document: { createElement: () => ({}) },
    });
    let text = "";
    (module.exports["injectStyles"] as (root: unknown) => void)({
      prepend: (sheet: { textContent: string }) => {
        text = sheet.textContent;
      },
    });
    if (text === "")
      throw Error("the popover polyfill no longer writes a <style> element");
    return text;
  });
}

// The page's content security policy: only Mneme's own files run or load, plus icons from XIVAPI, the inline scripts
// of html (index.html as built) by their hash, and the popover polyfill's fallback stylesheet by its hash.
export function contentSecurityPolicy(html: string): string {
  const scripts = [...html.matchAll(INLINE)].map((m) => hash(m[1] ?? ""));
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scripts].join(" "),
    ["style-src 'self'", ...popoverStyles().map(hash)].join(" "),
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
