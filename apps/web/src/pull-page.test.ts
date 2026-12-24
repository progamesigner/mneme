import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { computed, createSSRApp, defineComponent, h, provide } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "./format";
import en from "./locales/en.json";
import { PULL } from "./pull/context";
import MembersTable from "./pull/MembersTable.vue";
import RangeNote from "./pull/RangeNote.vue";
import { buildReport, type FileWindow, groupFiles } from "./report";
import { decodeShare, importShareKey } from "./share";
import windowBlob from "./share-fixtures/v1-window.blob.txt?raw";
import windowKey from "./share-fixtures/v1-window.key.txt?raw";
import { shareEntry } from "./share-flow";
import { syntheticLog } from "./synthetic-log";
import type { MemberMetric } from "./team";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const OLD =
  "The older analysis did not keep this. Open the log again to get it.";

// The members table of one window on one scale, as the pull page shows it.
async function table(
  window: FileWindow,
  metric: MemberMetric,
  buffs = { showBuffs: false, splitIds: false },
) {
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => window),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () =>
      h(MembersTable, {
        metric,
        range: undefined,
        checks: [],
        ...buffs,
      });
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  return { html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
}

// A share made before raidwides kept each member's damage says so in every raidwide column, never shows a zero.
test("an old share's damage taken shows the raidwide figures as not logged, with why", async () => {
  const old = await decodeShare(
    Uint8Array.from(atob(windowBlob.trim()), (c) => c.charCodeAt(0)),
    await importShareKey(windowKey.trim()),
  );
  const report = shareEntry(old).report;
  if (!report) throw new Error("no report");
  const window = groupFiles([report])[0]?.windows[0] as FileWindow;
  expect(window.raidwides.length).toBeGreaterThan(0);
  expect(window.raidwides.every((r) => r.targets === undefined)).toBe(true);
  const { html, text } = await table(window, "taken");
  // Each member: the raidwide share of their damage, the biggest raidwide and the mitigated count.
  expect(html.match(/class="not-logged(?: [^"]*)?"/g)).toHaveLength(
    window.rows.length * 3,
  );
  expect(html.split(OLD).length - 1).toBe(window.rows.length * 3);
  expect(text).not.toMatch(/raidwides 0|\b0 \/ \d/);
});

test("a new report fills the same columns from the raidwides' targets", async () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const window = groupFiles([report])[0]?.windows.find(
    (w) => w.status === "summary" && w.raidwides.length > 0,
  ) as FileWindow;
  const { html, text } = await table(window, "taken");
  expect(html).not.toContain("not-logged");
  expect(text).toMatch(/\d+ \/ \d+/);
  expect(text).toContain("raidwides ");
});

test("damage taken names the wipe attacks it leaves out, under the table and on no other scale", async () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const windows = groupFiles([report])[0]?.windows ?? [];
  const wiped = windows.find((w) => w.raidwides.some((r) => r.wipe));
  const clean = windows.find(
    (w) => w.raidwides.length > 0 && !w.raidwides.some((r) => r.wipe),
  );
  if (!wiped || !clean) throw new Error("no pull with and without a wipe");
  const note = en.members.wipeNote.replace("{names}", "Doom");
  expect((await table(wiped, "taken")).text).toContain(note);
  expect((await table(wiped, "dps")).text).not.toContain(note);
  expect((await table(clean, "taken")).text).not.toContain("Doom");
});

test("on a phone, party buff coverage is a line under each member's bar, from the same figures as the columns", async () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const window = groupFiles([report])[0]?.windows.find(
    (w) => w.status === "summary" && w.partyBuffs.length > 1,
  ) as FileWindow;
  expect(window).toBeDefined();
  const pct = (b: number) => (b > 0 ? `${Math.round(b * 100)}%` : "—");
  for (const splitIds of [false, true]) {
    const { html } = await table(window, "dps", { showBuffs: true, splitIds });
    const lines = [
      ...html.matchAll(
        /<td class="buff-line(?: [^"]*)?"[^>]*>([\s\S]*?)<\/td>/g,
      ),
    ].map(([, body]) =>
      (body ?? "")
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    );
    expect(lines).toHaveLength(window.rows.length);
    const names = (splitIds ? window.partyBuffs : window.mergedBuffs).map(
      (c) => c.name,
    );
    for (const row of window.rows) {
      const shares = splitIds ? row.buffs : row.mergedBuffs;
      const want = names
        .map((n, i) => `${n} ${pct(shares[i] ?? 0)}`)
        .join(en.members.coverageSep);
      expect(lines, `split ${splitIds}`).toContain(want.replace(/\s+/g, " "));
    }
  }
  const { html } = await table(window, "dps");
  expect(html).not.toContain("buff-line");
});

// Coverage depends on how long a buff lasts, so its ring has one neutral color; no ring where the buff never landed.
test("each buff coverage cell has a neutral ring beside its number, and a dash with no ring when it never landed", async () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const window = groupFiles([report])[0]?.windows.find(
    (w) => w.status === "summary",
  ) as FileWindow;
  for (const splitIds of [false, true]) {
    const { html } = await table(window, "dps", { showBuffs: true, splitIds });
    const cells = [
      ...html.matchAll(
        /<td class="num buff(?: [^"]*)?"[^>]*>([\s\S]*?)<\/td>/g,
      ),
    ].map(([, body]) => body ?? "");
    expect(cells.length).toBeGreaterThan(0);
    let rings = 0;
    for (const cell of cells) {
      const text = cell.replace(/<[^>]*>/g, "").trim();
      if (text === "—") expect(cell).not.toContain("<progress");
      else {
        expect(text).toMatch(/^\d+%$/);
        expect(cell).toMatch(/<progress[^>]*class="muted"/);
        rings++;
      }
    }
    expect(rings).toBeGreaterThan(0);
  }
});

// The range note sits in the tab row, so choosing a range never pushes the table down.
test("the members' range note is in the tab row, after the tabs and before the tools, not above the table", async () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const window = groupFiles([report])[0]?.windows.find(
    (w) => w.status === "summary",
  ) as FileWindow;
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => window),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () =>
      h(MembersTable, {
        metric: "dps",
        range: [306_000, 465_000],
        checks: [],
        showBuffs: false,
        splitIds: false,
      });
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  expect(html).not.toContain(en.members.onlyRange.split("{range}")[0]);
  const note = await renderToString(
    createSSRApp({
      render: () => h(RangeNote, { metric: "dps", range: [306_000, 465_000] }),
    }).use(createI18n({ legacy: false, locale: "en", messages: { en } })),
  );
  expect(note).toContain(en.members.onlyRange.replace("{range}", "5:06–7:45"));
  expect(note).toMatch(/class="tool-lead/);
  const source = readFileSync(
    new URL("./PullView.vue", import.meta.url),
    "utf8",
  );
  const strip = source.slice(
    source.indexOf("<TabStrip"),
    source.indexOf("</TabStrip>"),
  );
  const tools = strip.indexOf("#tools");
  expect(strip.indexOf("<RangeNote")).toBeGreaterThan(tools);
  expect(strip.indexOf("<RangeNote")).toBeLessThan(
    strip.indexOf("<BuffSwitches"),
  );
});
