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
import PersonTimeline from "../timeline/PersonTimeline.vue";
import CooldownPanel from "./CooldownPanel.vue";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const window = groupFiles([
  buildReport([new TextEncoder().encode(syntheticLog())]),
])[0]?.windows.find((w) => w.status === "summary") as FileWindow;

async function render(make: () => ReturnType<typeof h>) {
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => window),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return make;
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  return (await renderToString(app))
    .replace(/<!--.*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ");
}

// The table and the timeline read the same cooldowns: the same uses of possible, the same time held (the table
// to a tenth of a second, the timeline to the second).
test("the cooldown table and the timeline agree on uses and time held", async () => {
  let checked = 0;
  for (const row of window.rows) {
    const analysis = personalAnalysis(window, row.player);
    if (!analysis) continue;
    const held = analysis.cooldowns.filter((u) => u.heldMs >= 1000);
    if (held.length === 0) continue;
    const table = await render(() => h(CooldownPanel, { analysis }));
    const lanes = await render(() =>
      h(PersonTimeline, { window, analysis, range: undefined }),
    );
    for (const u of held) {
      const burst = analysis.burst?.statuses.some((s) =>
        u.actionIds.includes(s.actionId),
      );
      expect(table).toContain(`${u.uses} / ${u.possible}`);
      expect(table).toContain(`${(u.heldMs / 1000).toFixed(1)} s`);
      if (!burst)
        expect(lanes).toContain(
          `${u.uses} / ${u.possible}・${Math.round(u.heldMs / 1000)} s held`,
        );
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(3);
});
