import { expect, test, vi } from "vitest";
import { computed, createSSRApp, defineComponent, h, provide } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "../format";
import en from "../locales/en.json";
import { personalAnalysis } from "../personal";
import { PULL } from "../pull/context";
import { buildReport, type FileWindow, groupFiles } from "../report";
import { syntheticLog } from "../synthetic-log";
import { burstAligned } from "../team";
import BurstTab from "./BurstTab.vue";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const windows = groupFiles([
  buildReport([new TextEncoder().encode(syntheticLog())]),
])[0]?.windows.filter((w) => w.status === "summary") as FileWindow[];

async function tab(window: FileWindow, player: number) {
  const analysis = personalAnalysis(window, player);
  if (!analysis) throw new Error("no analysis");
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => window),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () => h(BurstTab, { analysis });
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  return { analysis, html };
}

const text = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

test("the timing summary adds up to the header's burst count, and each window has one result per status", async () => {
  let checked = 0;
  for (const w of windows)
    for (const row of w.rows) {
      const { analysis, html } = await tab(w, row.player);
      const table = analysis.burstRows;
      if (!table?.rows.length) continue;
      checked++;
      const summary = /<p class="summary(?: [^"]*)?"[^>]*>([^<]*)<\/p>/.exec(
        html,
      )?.[1];
      const pairs = [...(summary ?? "").matchAll(/met (\d+) \/ (\d+)/g)];
      const { hit, total } = burstAligned(analysis.burst);
      expect(pairs.reduce((a, m) => a + Number(m[1]), 0)).toBe(hit);
      expect(pairs.reduce((a, m) => a + Number(m[2]), 0)).toBe(total);
      const results = [
        ...html.matchAll(
          /<ul class="results(?: [^"]*)?"[^>]*>([\s\S]*?)<\/ul>/g,
        ),
      ];
      expect(results).toHaveLength(table.rows.length);
      for (const [, body] of results)
        expect(body?.match(/<li/g)).toHaveLength(table.statuses.length);
      // One result per line, from a fixed set: on time, late, missed, not used, on cooldown, or a dash.
      const words = results.flatMap(([, body]) =>
        [...(body ?? "").matchAll(/<b[^>]*>([^<]*)<\/b>/g)].map((m) => m[1]),
      );
      for (const word of words)
        expect(word).toMatch(
          /^(On time|\S+ late|Missed · used \S+|not used|On cooldown · not counted|—)$/,
        );
    }
  expect(checked).toBeGreaterThan(0);
});

test("own buff windows show apart from party buff timing, with full rules folded into one line", async () => {
  let rules = 0;
  for (const w of windows)
    for (const row of w.rows) {
      const { analysis, html } = await tab(w, row.player);
      const found = Array.isArray(analysis.jobWindows)
        ? analysis.jobWindows.filter((r) => r.windows.length)
        : [];
      rules += found.length;
      const page = text(html);
      expect(page).not.toContain("Other job buff windows");
      for (const r of found) {
        const counted = r.windows.filter((x) => x.state === "counted");
        const tables = html.split(`id="rule-${r.rule.key}"`).length - 1;
        const full = page.includes(`: all ${counted.length} full`);
        expect(tables + Number(full), r.rule.key).toBeGreaterThan(0);
      }
    }
  expect(rules).toBeGreaterThan(0);
});
