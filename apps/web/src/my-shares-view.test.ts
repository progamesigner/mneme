import { afterEach, expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { LOCALES } from "./i18n";
import en from "./locales/en.json";
import ja from "./locales/ja.json";
import zhCN from "./locales/zh-CN.json";
import zhTW from "./locales/zh-TW.json";
import MyShares from "./MyShares.vue";
import MySharesTools from "./MySharesTools.vue";
import type { MyShare } from "./my-shares";

afterEach(() => vi.unstubAllGlobals());

const messages = { en, ja, "zh-CN": zhCN, "zh-TW": zhTW };
const NOW = Date.UTC(2026, 11, 20, 12);

// Shares of one pull made the same day, seconds or minutes apart: half of them still live, half expired.
const shares: MyShare[] = [
  0, 40_000, 125_000, 3_600_000, 3_640_000, 3_725_000,
].map((offset, i) => ({
  id: `30-${String(i).repeat(22)}`,
  key: "k",
  deleteToken: "t",
  scope: "window",
  label: "Test Arena: Boss, pull 1",
  names: false,
  retention: 30,
  createdAt: NOW - 3 * 86_400_000 + offset,
  expiresAt: i < 3 ? NOW + 86_400_000 : NOW - 86_400_000,
}));

test.each(LOCALES)(
  "in %s, an empty share list has a title and guidance",
  async (locale) => {
    const app = createSSRApp({
      render: () =>
        h(MyShares, {
          shares: [],
          status: "ready",
          expired: () => false,
          remove: async () => undefined,
        }),
    });
    app.use(createI18n({ legacy: false, locale, messages }));
    const html = await renderToString(app);
    expect(html).toMatch(
      new RegExp(`<h2[^>]*>${messages[locale].myShares.emptyTitle}</h2>`),
    );
    expect(html).toMatch(
      new RegExp(`<p[^>]*>${messages[locale].myShares.empty}</p>`),
    );
  },
);

async function buttonNames(locale: string) {
  vi.stubGlobal("location", { origin: "https://example.test" });
  const app = createSSRApp({
    render: () =>
      h(MyShares, {
        shares,
        status: "ready",
        expired: (s: MyShare) => s.expiresAt <= NOW,
        remove: async () => undefined,
        clear: async () => ({ failed: 0, problem: undefined }),
      }),
  });
  app.use(createI18n({ legacy: false, locale, messages }));
  const html = await renderToString(app);
  return [...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map(
    (m) => m[1] ?? "",
  );
}

// A screen reader hears only a button's name, so each row's buttons must say which share they act on.
test.each(LOCALES)(
  "in %s, every copy, delete and remove button names its own share, even for one pull shared several times",
  async (locale) => {
    const names = await buttonNames(locale);
    // Three live rows have copy and delete; three expired rows have remove only.
    expect(names.length).toBe(9);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toContain("Test Arena: Boss");
  },
);

test("MySharesTools keeps the info tip and Delete all button at the end, disabling Delete all when empty", async () => {
  for (const list of [[], shares]) {
    const app = createSSRApp({
      render: () =>
        h(MySharesTools, {
          shares: list,
          status: "ready",
          clear: async () => ({ failed: 0, problem: undefined }),
        }),
    });
    app.use(createI18n({ legacy: false, locale: "en", messages }));
    const html = await renderToString(app);
    expect(html).not.toContain("tool-lead");
    expect(html).toMatch(/class="btn tool(?: [^"]*)?"/);
    expect(html.includes('class="btn tool" disabled')).toBe(list.length === 0);
  }
});
