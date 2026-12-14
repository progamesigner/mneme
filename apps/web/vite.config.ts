import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// The service worker precaches every built file (page, styles, scripts and the report worker) so the page opens and
// reads logs offline after one visit. A new version waits until the user reloads from the page's prompt, so an open
// page never loses the worker file it was built with. No manifest: offline use does not need installing.
// Job icons are precached; action icons are cached on first use.
export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,woff2}", "icons/621??.webp"],
        // Action icons (about 3 MB in all) are cached when first shown; text stays when one is missing offline.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes("/icons/"),
            handler: "CacheFirst",
            options: {
              cacheName: "icons",
              expiration: { maxEntries: 2000 },
            },
          },
        ],
      },
    }),
  ],
});
