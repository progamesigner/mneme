import { expect, test } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { LATE_MS, LATE_START_MS } from "../burst";
import en from "../locales/en.json";
import { type PersonalAnalysis, personalAnalysis } from "../personal";
import { buildReport, type FileWindow, groupFiles } from "../report";
import { syntheticLog } from "../synthetic-log";
import TabTip from "./TabTip.vue";

const window = groupFiles([
  buildReport([new TextEncoder().encode(syntheticLog())]),
])[0]?.windows.find((w) => w.status === "summary") as FileWindow;
const found = personalAnalysis(window, window.rows[0]?.player ?? 0);
if (!found) throw new Error("no analysis");
const analysis: PersonalAnalysis = found;

async function render(tab: string) {
  const app = createSSRApp(() => h(TabTip, { tab, analysis }));
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  return (await renderToString(app)).replace(/<!--[^>]*-->/g, "");
}
const text = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&#39;", "'")
    .replace(/\s+/g, " ")
    .trim();

test("the tab row's one explanation follows the tab: burst and rotation have one, sources none", async () => {
  const burst = await render("burst");
  expect(burst).toContain(`aria-label="${en.person.burstTip}"`);
  for (const k of ["what", "late", "cooling", "skipped", "source"] as const)
    expect(burst).toContain(en.burst.basis[k].title);
  expect(text(burst)).toContain(
    en.burst.basis.late.text.replace("{s}", String(LATE_START_MS / 1000)),
  );
  expect(text(burst)).toContain(
    en.burst.basis.skipped.text.replace("{s}", String(LATE_MS / 1000)),
  );
  expect(burst).toContain('href="#method"');
  const rotation = await render("rotation");
  expect(rotation).toContain(`aria-label="${en.person.rotationTip}"`);
  for (const k of ["idle", "gcd", "weave"] as const)
    expect(rotation).toContain(en.person.rotationBasis[k].title);
  expect(rotation).not.toContain(en.burst.basis.what.title);
  expect(await render("sources")).toBe("");
});
