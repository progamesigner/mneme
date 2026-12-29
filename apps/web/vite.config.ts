import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";
import { VitePWA, type VitePWAOptions } from "vite-plugin-pwa";
import { thirdPartyLicenses } from "./licenses";
import { withPolicy } from "./src/csp";

// The service worker precaches every built file (page, styles, scripts and the report worker) so the page opens and
// reads logs offline after one visit. A new version waits until the user reloads from the page's prompt, so an open
// page never loses the worker file it was built with. No manifest: offline use does not need installing.
// Game icons are linked from XIVAPI (icons.ts) and cached on first use; so are the action name files (i18n.ts),
// which are large and needed only for the language shown.
const { version } = JSON.parse(
  readFileSync(new URL("package.json", import.meta.url), "utf8"),
);
// CI gives the commit; local builds ask git; a build outside git shows the version alone.
const commit = (() => {
  if (process.env["GITHUB_SHA"]) return process.env["GITHUB_SHA"];
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
})();

// Exported for the share API tests, which check that the service worker leaves /api/ to the network.
export const workbox: VitePWAOptions["workbox"] = {
  // Navigations fall back to the cached page, except share API URLs, which only the Worker answers.
  navigateFallbackDenylist: [/^\/api\//],
  globPatterns: ["**/*.{js,css,html,svg,woff2}"],
  globIgnores: ["licenses/**"],
  // Icons are cached when first shown; text stays when one is missing offline.
  runtimeCaching: [
    {
      urlPattern: ({ url }) =>
        url.origin === "https://v2.xivapi.com" && url.pathname === "/api/asset",
      handler: "CacheFirst",
      options: {
        cacheName: "xivapi-icons",
        cacheableResponse: { statuses: [200] },
        expiration: { maxEntries: 2000 },
      },
    },
    {
      urlPattern: ({ url, sameOrigin }) =>
        sameOrigin && url.pathname.startsWith("/names/"),
      handler: "CacheFirst",
      options: {
        cacheName: "action-names",
        cacheableResponse: { statuses: [200] },
        // File names carry a content hash, so old versions only take space.
        expiration: { maxEntries: 8 },
      },
    },
  ],
};

// Writes the content security policy into the built _headers, hashing index.html's inline scripts as built, so the
// policy and the page cannot drift apart.
function contentSecurityPolicy(): Plugin {
  let outDir = "";
  return {
    name: "mneme-content-security-policy",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const html = readFileSync(resolve(outDir, "index.html"), "utf8");
      const headers = resolve(outDir, "_headers");
      writeFileSync(headers, withPolicy(readFileSync(headers, "utf8"), html));
    },
  };
}

export default defineConfig({
  build: { license: { fileName: "licenses/dependencies.json" } },
  // vue-i18n build flags: Composition API only, no devtools in production.
  define: {
    __VUE_I18N_FULL_INSTALL__: true,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: false,
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(commit),
  },
  plugins: [
    vue(),
    contentSecurityPolicy(),
    thirdPartyLicenses,
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      workbox,
    }),
  ],
});
