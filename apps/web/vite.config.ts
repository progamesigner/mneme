import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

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
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
})();

export default defineConfig({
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
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,woff2}"],
        // Icons are cached when first shown; text stays when one is missing offline.
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.origin === "https://v2.xivapi.com" &&
              url.pathname === "/api/asset",
            handler: "CacheFirst",
            options: {
              cacheName: "xivapi-icons",
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 2000 },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.includes("/names/"),
            handler: "CacheFirst",
            options: {
              cacheName: "action-names",
              cacheableResponse: { statuses: [200] },
              // File names carry a content hash, so old versions only take space.
              expiration: { maxEntries: 8 },
            },
          },
        ],
      },
    }),
  ],
});
