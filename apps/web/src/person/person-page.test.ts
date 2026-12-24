import { expect, test, vi } from "vitest";
import { computed, createSSRApp, defineComponent, h, provide } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "../format";
import { JOB_RULES } from "../jobs";
import en from "../locales/en.json";
import zhTW from "../locales/zh-TW.json";
import PersonView from "../PersonView.vue";
import { personalAnalysis } from "../personal";
import { PULL } from "../pull/context";
import { buildReport, type FileWindow, groupFiles } from "../report";
import { syntheticLog } from "../synthetic-log";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const base = groupFiles([
  buildReport([new TextEncoder().encode(syntheticLog())]),
])[0]?.windows.find(
  (w) => w.status === "summary" && w.raidwides.length > 0,
) as FileWindow;

// The person page of the window's first member, played as the given job; every tab rendered in turn.
async function page(job: string, locale: "en" | "zh-TW") {
  const first = base.rows[0];
  if (!first) throw new Error("no rows");
  const window = {
    ...base,
    rows: base.rows.map((r) => (r === first ? { ...r, abbreviation: job } : r)),
  } as FileWindow;
  const analysis = personalAnalysis(window, first.player);
  if (!analysis) throw new Error("no analysis");
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => window),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () =>
      h(PersonView, { analysis, orderBy: undefined, range: undefined });
  });
  const app = createSSRApp(Page);
  app.use(
    createI18n({
      legacy: false,
      locale,
      fallbackLocale: "en",
      messages: { en, "zh-TW": zhTW },
      missingWarn: false,
      fallbackWarn: false,
    }),
  );
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  return { html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
}

const JOBS = Object.keys(JOB_RULES);

test("there is a page for every job with rules", () => {
  expect(JOBS).toHaveLength(21);
});

test.each(JOBS)(
  "%s: the person page renders with no broken values",
  async (job) => {
    const { text } = await page(job, "en");
    expect(text).toContain("Job checks");
    expect(text).not.toMatch(/undefined|NaN|\[object|\{[a-z]+\}/);
  },
);

// An estimate is shown only through EstimateMark, so every 估 on the page is that mark's.
test.each(JOBS)("%s: every 估 on the page is an estimate mark", async (job) => {
  const { html } = await page(job, "zh-TW");
  const marks = html.match(/class="mark(?: [^"]*)?"[^>]*>估</g)?.length ?? 0;
  // 估計, 估算 and 評估 are words in sentences, not the mark.
  const bare =
    html.replace(/<[^>]*>/g, "").match(/(?<!評)估(?![計算])/g)?.length ?? 0;
  expect(bare).toBe(marks);
});
