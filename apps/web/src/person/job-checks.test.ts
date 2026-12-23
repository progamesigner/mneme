import { expect, test, vi } from "vitest";
import { computed, createSSRApp, defineComponent, h, provide } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import ja from "../locales/ja.json";
import zhCN from "../locales/zh-CN.json";
import zhTW from "../locales/zh-TW.json";
import type { PersonalAnalysis } from "../personal";
import { PULL } from "../pull/context";
import JobChecks from "./JobChecks.vue";

const goal = (key: string) => ({
  job: "PLD",
  key,
  actual: 1,
  target: 1,
  unit: "count" as const,
  higherIsBetter: true,
  confidence: "logged" as const,
  source: "",
});
// Two checks met and one only recorded, with nothing to fix.
vi.mock("./checks", () => ({
  jobChecks: () => ({
    todo: [],
    passed: [
      { goal: goal("a"), observed: false },
      { goal: goal("b"), observed: false },
      { goal: goal("c"), observed: true },
    ],
  }),
}));

const messages = { en, ja, "zh-CN": zhCN, "zh-TW": zhTW };

async function fold(locale: keyof typeof messages) {
  const analysis = {
    row: { player: 1, level: 100, abbreviation: "PLD" },
    job: {},
    pvp: false,
  } as unknown as PersonalAnalysis;
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => ({})),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    } as never);
    return () => h(JobChecks, { analysis, range: undefined });
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale, messages, missingWarn: false }));
  const html = await renderToString(app);
  const button =
    /<button[^>]*class="fold-row[^"]*"[^>]*>([\s\S]*?)<\/button>/.exec(
      html,
    )?.[1] ?? "";
  return button
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

test("the folded line puts one separator between the checks met and those only recorded", async () => {
  for (const locale of Object.keys(messages) as (keyof typeof messages)[]) {
    const sep = messages[locale].partSep.trim();
    const text = await fold(locale);
    const met =
      messages[locale].check.passed.split(" | ")[0]?.replace("{n}", "2") ?? "";
    const observed =
      messages[locale].check.observed.split(" | ")[0]?.replace("{n}", "1") ??
      "";
    expect(text, locale).toContain(
      `${met}${messages[locale].partSep}${observed}`.replace(/\s+/g, " "),
    );
    expect(text.split(sep).length - 1, locale).toBe(1);
  }
});
