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
import PersonTimeline from "./PersonTimeline.vue";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const window = groupFiles([
  buildReport([new TextEncoder().encode(syntheticLog())]),
])[0]?.windows.find((w) => w.status === "summary") as FileWindow;

async function render(player: number) {
  const analysis = personalAnalysis(window, player);
  if (!analysis) return "";
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => window),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () => h(PersonTimeline, { window, analysis, range: undefined });
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  return (await renderToString(app)).replace(/<!--.*?-->/g, "");
}

// The other rows open from the card's own last row, below the time scale, never as a button under the card.
test("the row that shows the other rows is the card's last row, under the scale, naming the rows it opens", async () => {
  let checked = 0;
  for (const row of window.rows) {
    const html = await render(row.player);
    const fold = /<button[^>]*class="fold-row[^"]*"[^>]*>/.exec(html)?.[0];
    if (!fold) continue;
    checked++;
    expect(fold).toContain('aria-expanded="false"');
    const controls = /aria-controls="([^"]+)"/.exec(fold)?.[1] ?? "";
    expect(html).toContain(`id="${controls}"`);
    const frame = html.search(/class="[^"]*\bframe\b[^"]*"/);
    const axis = html.search(/class="cell axis(?: [^"]*)?"/);
    const at = html.indexOf(fold);
    expect(frame).toBeGreaterThan(-1);
    expect(axis).toBeGreaterThan(frame);
    expect(at).toBeGreaterThan(axis);
    // Still inside the card: the frame closes after the fold row, and nothing but the card ends the section.
    expect(html.slice(at).indexOf("</section>")).toBeGreaterThan(-1);
    expect(html.slice(at)).not.toMatch(/class="btn outline small(?: [^"]*)?"/);
  }
  expect(checked).toBeGreaterThan(0);
});
