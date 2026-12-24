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
import BurstTab from "./BurstTab.vue";
import CooldownPanel from "./CooldownPanel.vue";
import RotationTab from "./RotationTab.vue";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const window = groupFiles([
  buildReport([new TextEncoder().encode(syntheticLog())]),
])[0]?.windows.find((w) => w.status === "summary") as FileWindow;

async function render(make: () => ReturnType<typeof h>, raw = false) {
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
  const html = (await renderToString(app)).replace(/<!--.*?-->/g, "");
  if (raw) return html;
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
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

// A time chip: minutes:seconds on it, tenths in its spoken name and title.
const chip = (exact: string, shown: string) =>
  `<button type="button" class="time-chip hit(?: [^"]*)?"[^>]*aria-label="${en.ui.timeAt.replace("{range}", exact)}" title="${exact}"[^>]*>[\\s\\S]*?</svg>\\s*${shown}\\s*</button>`;

test("each defensive use time is its own time chip, side by side with no separator", async () => {
  const row = window.rows.find(
    (r) => personalAnalysis(window, r.player)?.defensives.length,
  );
  const found = row && personalAnalysis(window, row.player);
  if (!found) throw new Error("no member with defensives");
  const [first, ...rest] = found.defensives;
  if (!first) throw new Error("no defensive");
  const analysis = {
    ...found,
    defensives: [{ ...first, uses: 3, times: [0, 30400, 250000] }, ...rest],
  };
  const html = await render(() => h(CooldownPanel, { analysis }), true);
  expect(html).toMatch(
    new RegExp(
      `<span class="time-list(?: [^"]*)?"[^>]*>\\s*${chip("0:00.0", "0:00")}\\s*${chip("0:30.4", "0:30")}\\s*${chip("4:10.0", "4:10")}\\s*</span>`,
    ),
  );
});

test("a potion note's times are time chips", async () => {
  const found = window.rows
    .map((r) => personalAnalysis(window, r.player))
    .find((a) => a?.burst);
  if (!found?.burst) throw new Error("no member with burst");
  const analysis = {
    ...found,
    burst: {
      ...found.burst,
      potions: [
        {
          name: "Gemdraught",
          fromMs: 60000,
          toMs: 90000,
          coveredMs: 0,
          nearest: { name: "Divination", offsetMs: 40000 },
        },
      ],
    },
  };
  const html = await render(() => h(BurstTab, { analysis }), true);
  expect(html).toMatch(new RegExp(chip("1:00.0", "1:00")));
  expect(html).toMatch(new RegExp(chip("1:40.0", "1:40")));
});

test("the rotation and burst tabs show every time point as a time chip, none as plain text buttons", async () => {
  let pages = 0;
  for (const row of window.rows) {
    const analysis = personalAnalysis(window, row.player);
    if (!analysis) continue;
    for (const Tab of [RotationTab, BurstTab]) {
      const html = await render(() => h(Tab, { analysis }), true);
      expect(html).not.toMatch(/<button[^>]*class="time(?: [^"]*)?"/);
      pages++;
    }
  }
  expect(pages).toBeGreaterThan(10);
});
