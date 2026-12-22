import { expect, test, vi } from "vitest";
import { computed, createSSRApp, defineComponent, h, provide } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "../format";
import en from "../locales/en.json";
import { buildReport, type FileWindow } from "../report";
import { syntheticLog } from "../synthetic-log";
import { killingBlow } from "../timeline";
import { PULL } from "./context";
import DeathSheet from "./DeathSheet.vue";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const report = buildReport([new TextEncoder().encode(syntheticLog())]);
const window = report.windows.find((w) =>
  w.raidwides.some((r) => r.wipe),
) as FileWindow;

async function sheet(index: number) {
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => window),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () => h(DeathSheet, { index });
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

test("a death to a wipe attack says so where the killing blow is, and does not ask for mitigation", async () => {
  const wipe = window.raidwides.find((r) => r.wipe);
  const index = window.deaths.findIndex(
    (d) => killingBlow(d)?.actionId === wipe?.actionId,
  );
  expect(index).toBeGreaterThanOrEqual(0);
  const text = await sheet(index);
  expect(text).toContain(en.raidwide.wipe);
  expect(text).toContain(en.deaths.nextWipe);
  expect(text).not.toContain(en.deaths.next);
  expect(text).not.toContain(en.deaths.noMitigation);
  const other = window.deaths.findIndex(
    (d) => killingBlow(d)?.actionId !== wipe?.actionId,
  );
  const plain = await sheet(other);
  expect(plain).toContain(en.deaths.next);
  expect(plain).not.toContain(en.raidwide.wipe);
});
