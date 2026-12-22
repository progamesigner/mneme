import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { type Component, createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { ANALYSIS_VERSION } from "./analysis-version";
import FightsView from "./FightsView.vue";
import HomeView from "./HomeView.vue";
import en from "./locales/en.json";
import { buildReport, type FileWindow, groupFiles } from "./report";
import type { SavedMeta } from "./saved";
import { summarize } from "./saved-state";
import { syntheticLog } from "./synthetic-log";
import { listFights } from "./trends";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const report = buildReport([new TextEncoder().encode(syntheticLog())]);

async function render(component: Component, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  const html = await renderToString(app);
  return { html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
}

const header = {
  records: 10,
  invalid: 0,
  plugin: "3.0.3.7",
  language: undefined,
  region: "TraditionalChinese",
};
const meta = (change: Partial<SavedMeta>): SavedMeta => ({
  id: "Network_30307_20261207.log|10|7",
  name: "Network_30307_20261207.log",
  size: 10,
  lastModified: 7,
  region: "",
  version: "7.3",
  header,
  readAt: 1,
  app: "2.1.0",
  analysis: ANALYSIS_VERSION,
  fights: 3,
  head: "",
  ...change,
});
const home = (saved: SavedMeta[]) =>
  render(HomeView, {
    entries: [],
    hidden: new Set(),
    duplicates: 0,
    saved,
    savedStatus: "ready",
    savedProblem: undefined,
    shareCount: 0,
    deleted: undefined,
  });

test("a saved report's row names its zones and pulls, opens at its ref, and never puts the file name in a link", async () => {
  const { html, text } = await home([
    meta({ ref: "abcdefghij", summary: summarize(report) }),
  ]);
  expect(html).toContain('href="/r/abcdefghij"');
  expect(text).toContain(["Test Arena", "Test Dungeon"].join(en.listSep));
  expect(text).toContain("3 pulls");
  expect(text).toContain("2 cleared");
  expect(text).toContain("Best wipe 41.1% left");
  expect(html).not.toContain("Network_30307");
  for (const [, href] of html.matchAll(/href="([^"]*)"/g))
    expect(href).toMatch(/^(\/r\/[a-z2-7]{10}|#\w+)$/);
});

test("a report saved before summaries shows its file name and fight count; a missing version asks for it", async () => {
  const { html, text } = await home([meta({ version: "", ref: "abcdefghij" })]);
  const row = text.slice(
    text.indexOf("My shares"),
    text.indexOf("Mneme keeps"),
  );
  expect(row).toContain("Network_30307_20261207.log");
  expect(row).toContain("3 fights");
  expect(html).toMatch(/<select class="ask" aria-label="[^"]*version/i);
  expect(row).not.toContain("Verified");
});

test("a report from a newer Mneme cannot be opened and says why", async () => {
  const { html, text } = await home([
    meta({
      ref: "abcdefghij",
      analysis: ANALYSIS_VERSION + 1,
      summary: summarize(report),
    }),
  ]);
  expect(html).not.toContain('href="/r/');
  expect(text).toContain("Saved by a newer Mneme");
});

// The lead button says why it opens that pull: the first clear, else the closest wipe, else the latest pull.
test("the fights page opens the first clear, the closest wipe or the latest pull, and says which", async () => {
  const groups = groupFiles([report]);
  const withOutcomes = (
    outcome: (w: FileWindow, i: number) => FileWindow["outcome"],
  ) =>
    listFights(
      groups.map((g) => ({
        ...g,
        windows: g.windows.map((w, i) => ({ ...w, outcome: outcome(w, i) })),
      })),
    );
  const text = async (fights: ReturnType<typeof listFights<FileWindow>>) =>
    (
      await render(FightsView, {
        fights,
        title: "",
        idle: 0,
        support: () => undefined,
      })
    ).text;
  expect(await text(listFights(groups))).toContain(
    "See the first clear (pull 2)",
  );
  const wipes = await text(withOutcomes(() => "wipe"));
  expect(wipes).toContain("See the closest wipe (pull 2)");
  expect(wipes).not.toContain("first clear");
  const unknown = await text(withOutcomes(() => "unknown"));
  expect(unknown).toContain("See the latest pull (pull 2)");
  expect(unknown).not.toMatch(/closest|first clear/);
});

test("picking logs to see together is offered only when there are two to pick", async () => {
  const one = meta({ ref: "abcdefghij", summary: summarize(report) });
  const two = {
    ...one,
    id: "Network_30307_20261208.log|10|7",
    ref: "bcdefghijk",
  };
  expect((await home([one])).text).not.toContain(en.home.pick);
  expect((await home([one, two])).text).toContain(en.home.pick);
});

// Red is for deaths and errors; a choice still to make is something to look at, so it is hold.
test("a missing region or version is asked for in the hold color, not the error red", async () => {
  const { html } = await home([meta({ version: "", ref: "abcdefghij" })]);
  expect(html).toContain('<select class="ask"');
  const source = readFileSync(
    new URL("./HomeView.vue", import.meta.url),
    "utf8",
  );
  const rule = source.slice(source.indexOf("select.ask {"));
  const body = rule.slice(0, rule.indexOf("}"));
  expect(body).toContain("var(--hold)");
  expect(body).not.toContain("var(--bad)");
});
