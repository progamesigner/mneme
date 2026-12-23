import { expect, test } from "vitest";
import { computed, createSSRApp, defineComponent, h, provide } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "../format";
import en from "../locales/en.json";
import { buildReport, type FileWindow } from "../report";
import { syntheticLog } from "../synthetic-log";
import { killingBlow } from "../timeline";
import { PULL } from "./context";
import EventList from "./EventList.vue";

const report = buildReport([new TextEncoder().encode(syntheticLog())]);
const window = report.windows.find(
  (w) => w.status === "summary" && w.revives.length > 0,
) as FileWindow;

async function rows(props: Record<string, unknown> = {}, shown = window) {
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => shown),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () => h(EventList, props);
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  return [...html.matchAll(/<li class="(\w+)"[^>]*>([\s\S]*?)<\/li>/g)].map(
    ([, kind, body]) => ({
      kind,
      body,
      text: (body ?? "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    }),
  );
}

test("a revive has its own row after its death: who raised them and how long they were down", async () => {
  const all = await rows();
  const revive = window.revives[0];
  const death = all.find((r) => r.kind === "death");
  const raised = all.find((r) => r.kind === "revive");
  expect(death?.text).toMatch(/Player \d+ · \S+ died/);
  expect(death?.text).not.toMatch(/revived/i);
  expect(death?.text).toContain(en.event.recap);
  const down = window.deaths.findLast(
    (d) => d.player === revive?.player && d.offsetMs <= (revive?.offsetMs ?? 0),
  );
  const s = (((revive?.offsetMs ?? 0) - (down?.offsetMs ?? 0)) / 1000).toFixed(
    1,
  );
  expect(raised?.text).toContain(`Player ${revive?.player} revived`);
  expect(raised?.text).toContain(`raised by Player ${revive?.raiser}`);
  expect(raised?.text).toContain(`down ${s} s`);
  expect(raised?.body).toContain("event-mark revive");
  expect(all.findIndex((r) => r.kind === "revive")).toBeGreaterThan(
    all.findIndex((r) => r.kind === "death"),
  );
});

test("each kind of event has its mark, and downtime says it is not counted in GCD", async () => {
  const all = await rows();
  const kinds = new Set(all.map((r) => r.kind));
  expect(kinds).toContain("raidwide");
  for (const r of all) expect(r.body).toContain("event-mark");
  const downtime = all.find((r) => r.kind === "downtime");
  if (window.downtime.length) expect(downtime?.text).toContain(en.event.noGcd);
  const raid = all.find((r) => r.kind === "raidwide");
  expect(raid?.text).toMatch(/hit \d+/);
});

test("a member's own list has only their deaths and revives", async () => {
  const player = window.revives[0]?.player;
  const own = await rows({ player });
  expect(own.map((r) => r.kind).sort()).toEqual(
    [
      ...window.deaths.filter((d) => d.player === player).map(() => "death"),
      ...window.revives.filter((r) => r.player === player).map(() => "revive"),
    ].sort(),
  );
});

test("a wipe attack is its own kind of raidwide row: its tag and mark, no mitigation verdict", async () => {
  const wipes = window.raidwides.filter((r) => r.wipe);
  expect(wipes.length).toBeGreaterThan(0);
  const raids = (await rows()).filter((r) => r.kind === "raidwide");
  const marked = raids.filter((r) => r.text.includes(en.raidwide.wipe));
  expect(marked).toHaveLength(wipes.length);
  for (const r of marked) {
    expect(r.body).toMatch(/event-mark[^"]*\bwipe\b/);
    expect(r.text).not.toContain(en.raidwide.bare);
  }
});

test("a death row gives the HP before the killing blow as a share of max HP, or as HP when max HP is unknown", async () => {
  const i = window.deaths.findIndex((d) => {
    const b = killingBlow(d);
    return b?.hp !== undefined && b.maxHp;
  });
  const b = killingBlow(window.deaths[i] ?? { recap: [] });
  expect(b?.maxHp).toBeTruthy();
  const hp = en.event.blowHp.replace("{hp}", (b?.hp ?? 0).toLocaleString("en"));
  const share = `${Math.round(((b?.hp ?? 0) / (b?.maxHp ?? 1)) * 100)}%`;
  const deathRows = async (shown: FileWindow) =>
    (await rows({}, shown)).filter((r) => r.kind === "death");
  const row = (await deathRows(window))[i];
  expect(row?.text).toContain(en.event.blowShare.replace("{p}", share));
  expect(row?.text).not.toContain(hp);
  // Without max HP, the same row falls back to the HP number.
  const bare = {
    ...window,
    deaths: window.deaths.map((d) => ({
      ...d,
      recap: d.recap.map((e) => ({ ...e, maxHp: undefined })),
    })),
  } as FileWindow;
  expect((await deathRows(bare))[i]?.text).toContain(hp);
});
