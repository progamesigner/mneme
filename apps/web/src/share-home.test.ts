import { afterEach, expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { ANALYSIS_VERSION } from "./analysis-version";
import en from "./locales/en.json";
import ShareHome from "./ShareHome.vue";
import type { OpenedShare } from "./share-flow";

afterEach(() => {
  vi.unstubAllGlobals();
});

// "View the report", "Share" and "Copy link" sit in one row on a share page, so they are the same height.
test("the share page's buttons are one size", async () => {
  vi.stubGlobal("navigator", { share: async () => {} });
  const share = {
    payload: {
      scope: { kind: "file" },
      names: false,
      analysisVersion: ANALYSIS_VERSION,
    },
    createdAt: 0,
    expiresAt: 0,
  } as unknown as OpenedShare;
  const app = createSSRApp({
    render: () =>
      h(ShareHome, {
        state: { status: "ready", share },
        link: "https://example.invalid/s/id#key",
      }),
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  const html = await renderToString(app);
  const buttons = [
    ...html.matchAll(/<button[^>]*class="([^"]*)"[^>]*>\s*([^<]*?)\s*</g),
  ].map(([, classes, text]) => ({
    text,
    small: /\bsmall\b/.test(classes ?? ""),
  }));
  expect(buttons.map((b) => b.text)).toEqual([
    "View the report",
    "Share",
    "Copy link",
  ]);
  expect(buttons.filter((b) => b.small)).toEqual([]);
});
