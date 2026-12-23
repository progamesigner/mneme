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
import RotationTab from "./RotationTab.vue";
import TabTip from "./TabTip.vue";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const windows = groupFiles([
  buildReport([new TextEncoder().encode(syntheticLog())]),
])[0]?.windows.filter((w) => w.status === "summary") as FileWindow[];

// How to read and use the timeline: a guide to its controls, not a rule, kept whole.
const EXEMPT = new Set([zhTW.timeline.tip]);

// Every explanation on a member's page in Traditional Chinese: the burst tab, the rotation tab and the tab row's.
async function tips(window: FileWindow, player: number, job?: string) {
  const shown = job
    ? ({
        ...window,
        rows: window.rows.map((r) =>
          r.player === player ? { ...r, abbreviation: job } : r,
        ),
      } as FileWindow)
    : window;
  const analysis = personalAnalysis(shown, player);
  if (!analysis) return [];
  const out: string[] = [];
  for (const view of [
    () => h(PersonView, { analysis, orderBy: undefined, range: undefined }),
    () => h(RotationTab, { analysis }),
    () => h(TabTip, { tab: "rotation", analysis }),
  ]) {
    const Page = defineComponent(() => {
      provide(PULL, {
        window: computed(() => shown),
        label: (n: number) => `Player ${n}`,
        review: () => {},
        showDeath: () => {},
        openPerson: () => {},
      });
      return view;
    });
    const app = createSSRApp(Page);
    app.use(
      createI18n({
        legacy: false,
        locale: "zh-TW",
        fallbackLocale: "en",
        messages: { en, "zh-TW": zhTW },
        missingWarn: false,
        fallbackWarn: false,
      }),
    );
    app.provide(TIME_OF_DAY, () => true);
    app.provide(SHOW_NAMES, () => true);
    const html = await renderToString(app);
    for (const m of html.matchAll(
      /<div id="([^"]+)" popover class="[^"]*\btip\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g,
    )) {
      const label = new RegExp(
        `aria-label="([^"]*)"[^>]*popovertarget="${m[1]}"|popovertarget="${m[1]}"[^>]*aria-label="([^"]*)"`,
      ).exec(html);
      if (EXEMPT.has(label?.[1] ?? label?.[2] ?? "")) continue;
      out.push((m[2] ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, ""));
    }
  }
  return out;
}

// Each job's own tables and the job whose page may explain them.
const OWN: Record<string, string> = {
  blm: "BLM",
  triplecast: "BLM",
  mnk: "MNK",
  ast: "AST",
  dances: "DNC",
  esteem: "DRK",
};

test("a member's page explains only their own job's rules, each in at most 220 characters", {
  timeout: 60000,
}, async () => {
  // Each member of the first pull as their own job, and the first member as every job.
  const w = windows[0] as FileWindow;
  const cases = [
    ...w.rows.map((r) => [r.player, r.abbreviation] as const),
    ...Object.keys(JOB_RULES).map(
      (job) => [w.rows[0]?.player ?? 0, job] as const,
    ),
  ];
  let pages = 0;
  const seen: string[] = [];
  for (const [player, job] of cases) {
    const all = await tips(w, player, job);
    if (!all.length) continue;
    pages++;
    seen.push(...all);
    for (const tip of all) expect(tip.length, tip).toBeLessThanOrEqual(220);
    for (const [key, owner] of Object.entries(OWN)) {
      if (owner === job) continue;
      const first =
        (zhTW.rotation.rules as Record<string, string[]>)[key]?.[0] ?? "";
      expect(all.join(" "), `${job} shows ${key}`).not.toContain(
        first.replace(/\s+/g, ""),
      );
    }
  }
  expect(pages).toBe(cases.length);
  // The job tables' own explanations are on the pages at all: combos for the jobs with them, Black Mage's for BLM.
  for (const key of ["combo", "blm"])
    expect(seen.join(" ")).toContain(
      (
        (zhTW.rotation.rules as Record<string, string[]>)[key]?.[0] ?? ""
      ).replace(/\s+/g, ""),
    );
});
