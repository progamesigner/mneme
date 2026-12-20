import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import { contentSecurityPolicy, OTHER_ORIGINS } from "./csp";

const directives = (policy: string) =>
  new Map(
    policy.split(";").map((d) => {
      const [name = "", ...sources] = d.trim().split(/\s+/);
      return [name, sources] as const;
    }),
  );

// requests.test.ts checks the page's code against OTHER_ORIGINS; the policy lets the browser reach those and no more.
test("the policy allows the same other sites that requests.test.ts allows, and nothing else", () => {
  const policy = directives(contentSecurityPolicy("<script>x</script>"));
  const sites = new Set(
    [...policy.values()].flat().filter((s) => /^[a-z]+:\/\//.test(s)),
  );
  expect([...sites]).toEqual([...OTHER_ORIGINS]);
  expect(policy.get("default-src")).toEqual(["'self'"]);
  expect(policy.get("img-src")).toEqual(["'self'", ...OTHER_ORIGINS]);
  expect(policy.get("connect-src")).toEqual(["'self'", ...OTHER_ORIGINS]);
  expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
  expect(policy.get("base-uri")).toEqual(["'none'"]);
  expect(policy.get("form-action")).toEqual(["'none'"]);
});

const sha256 = (text: string) =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

// The popover polyfill styles popovers from a stylesheet it constructs. A browser that has no popovers and cannot
// construct one (Safari 16.0 to 16.3) gets a <style> element instead, which applies only when the policy names its hash.
test("the policy allows the popover polyfill's fallback stylesheet by its hash, and no other inline style", async () => {
  const styles: string[] = [];
  vi.stubGlobal("window", {});
  vi.stubGlobal("CSS", { escape: (name: string) => name });
  vi.stubGlobal("Document", class {});
  vi.stubGlobal("document", { createElement: () => ({}) });
  const { injectStyles } = await import("@oddbird/popover-polyfill/fn");
  // With cascade layers, as in Safari 16, and without.
  for (const layers of [true, false]) {
    vi.stubGlobal("CSSLayerBlockRule", layers ? class {} : undefined);
    injectStyles({
      prepend: (sheet: { textContent: string }) =>
        styles.push(sheet.textContent),
    } as unknown as ShadowRoot);
  }
  vi.unstubAllGlobals();
  expect(styles).toHaveLength(2);
  expect(styles[0]).toContain("@layer popover-polyfill {");
  expect(styles[1]).not.toContain("@layer");
  const policy = directives(contentSecurityPolicy("<script>x</script>"));
  expect(policy.get("style-src")).toEqual(["'self'", ...styles.map(sha256)]);
});

// The page loads the package's main module; the policy and the test above read its "fn" builds.
test("every build of the popover polyfill writes the same styles", () => {
  const require = createRequire(import.meta.url);
  const dist = dirname(require.resolve("@oddbird/popover-polyfill/fn"));
  const styles = ["popover.js", "popover-fn.js", "popover-fn.cjs.js"].map(
    (file) => {
      const text = readFileSync(join(dist, file), "utf8");
      return text.slice(
        text.indexOf("function getStyles("),
        text.indexOf("var popoverStyleSheet"),
      );
    },
  );
  expect(styles[0]).toMatch(/^function getStyles\(/);
  expect(new Set(styles).size).toBe(1);
});
