import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { type Component, createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { ANALYSIS_VERSION } from "./analysis-version";
import { addFiles, type Entry } from "./entry";
import FightsView from "./FightsView.vue";
import HomeView from "./HomeView.vue";
import en from "./locales/en.json";
import { buildReport, type FileWindow, groupFiles } from "./report";
import type { SavedMeta } from "./saved";
import { summarize } from "./saved-state";
import { STALE } from "./stale";
import { syntheticLog } from "./synthetic-log";
import { listFights } from "./trends";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const report = buildReport([new TextEncoder().encode(syntheticLog())]);

async function render(
  component: Component,
  props: Record<string, unknown>,
  stale: (file: number) => number | undefined = () => undefined,
) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.provide(STALE, stale);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  const html = await renderToString(app);
  return { html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
}

const header = {
  records: 10,
  invalid: 0,
  plugin: "3.0.3.7",
  language: undefined,
  region: "TraditionalChinese",
};
const meta = (change: Partial<SavedMeta>): SavedMeta => ({
  id: "Network_30307_20261207.log|10|7",
  name: "Network_30307_20261207.log",
  size: 10,
  lastModified: 7,
  region: "",
  version: "7.3",
  header,
  readAt: 1,
  app: "2.1.0",
  analysis: ANALYSIS_VERSION,
  fights: 3,
  head: "",
  ...change,
});
const home = (
  saved: SavedMeta[],
  entries: Entry[] = [],
  notice:
    | { kind: "duplicate" | "updated"; keys: string[] }
    | undefined = undefined,
) =>
  render(HomeView, {
    entries,
    hidden: new Set(),
    notice,
    saved,
    savedStatus: "ready",
    savedProblem: undefined,
    shareCount: 0,
    deleted: undefined,
  });

test("a saved report's row names its zones and pulls, opens at its ref, and never puts the file name in a link", async () => {
  const { html, text } = await home([
    meta({ ref: "abcdefghij", summary: summarize(report) }),
  ]);
  expect(html).toContain('href="/r/abcdefghij"');
  expect(text).toContain(["Test Arena", "Test Dungeon"].join(en.listSep));
  expect(text).toContain("3 pulls");
  expect(text).toContain("2 cleared");
  expect(text).toContain("Best 41.1% left");
  expect(html).not.toContain("Network_30307");
  for (const [, href] of html.matchAll(/href="([^"]*)"/g))
    expect(href).toMatch(/^(\/r\/[a-z2-7]{10}|#\w+)$/);
});

test("a report saved before summaries shows its file name and fight count; a missing version asks for it", async () => {
  const { html, text } = await home([meta({ version: "", ref: "abcdefghij" })]);
  const row = text.slice(
    text.indexOf("My shares"),
    text.indexOf("Mneme keeps"),
  );
  expect(row).toContain("Network_30307_20261207.log");
  expect(row).toContain("3 fights");
  expect(html).toMatch(
    /<select class="ask(?: [^"]*)?"[^>]*aria-label="[^"]*version/i,
  );
  expect(row).not.toContain("Verified");
});

test("a report from a newer Mneme cannot be opened and says why", async () => {
  const { html, text } = await home([
    meta({
      ref: "abcdefghij",
      analysis: ANALYSIS_VERSION + 1,
      summary: summarize(report),
    }),
  ]);
  expect(html).not.toContain('href="/r/');
  expect(text).toContain("Saved by a newer Mneme");
});

// The lead button says why it opens that pull: the first clear, else the closest wipe, else the latest pull.
test("the fights page opens the first clear, the closest wipe or the latest pull, and says which", async () => {
  const groups = groupFiles([report]);
  const withOutcomes = (
    outcome: (w: FileWindow, i: number) => FileWindow["outcome"],
  ) =>
    listFights(
      groups.map((g) => ({
        ...g,
        windows: g.windows.map((w, i) => ({ ...w, outcome: outcome(w, i) })),
      })),
    );
  const text = async (fights: ReturnType<typeof listFights<FileWindow>>) =>
    (
      await render(FightsView, {
        fights,
        title: "",
        idle: 0,
        support: () => undefined,
      })
    ).text;
  expect(await text(listFights(groups))).toContain(
    "See the first clear (pull 2)",
  );
  const wipes = await text(withOutcomes(() => "wipe"));
  expect(wipes).toContain("See the closest wipe (pull 2)");
  expect(wipes).not.toContain("first clear");
  const unknown = await text(withOutcomes(() => "unknown"));
  expect(unknown).toContain("See the latest pull (pull 2)");
  expect(unknown).not.toMatch(/closest|first clear/);
});

test("picking logs to see together is offered only when there are two to pick", async () => {
  const one = meta({ ref: "abcdefghij", summary: summarize(report) });
  const two = {
    ...one,
    id: "Network_30307_20261208.log|10|7",
    ref: "bcdefghijk",
  };
  expect((await home([one])).text).not.toContain(en.home.pick);
  expect((await home([one, two])).text).toContain(en.home.pick);
});

// Red is for deaths and errors; a choice still to make is something to look at, so it is hold.
test("a missing game version is asked for by one red outlined button, as the board draws it", async () => {
  const { html } = await home([meta({ version: "", ref: "abcdefghij" })]);
  expect(html).toMatch(/<select class="ask(?: [^"]*)?"/);
  const source = readFileSync(
    new URL("./HomeView.vue", import.meta.url),
    "utf8",
  );
  const rule = source.slice(source.indexOf("select.ask {"));
  const body = rule.slice(0, rule.indexOf("}"));
  expect(body).toContain("var(--bad)");
});

// Opening and deleting never share a target: the link covers only its zone, and the trash sits outside it.
test("a row is two zones: the title and › open it, the trash beside them only deletes, title first in tab order", async () => {
  const { html, text } = await home([
    meta({ ref: "abcdefghij", summary: summarize(report) }),
  ]);
  const zone = html.search(/class="zone(?: [^"]*)?"/);
  const act = html.search(/class="[^"]*\bact\b/);
  const link = html.indexOf('href="/r/abcdefghij"');
  const go = html.search(/class="go(?: [^"]*)?"/);
  const trash = html.indexOf('aria-label="Delete ');
  expect(zone).toBeGreaterThan(-1);
  expect([zone, link, go, act, trash]).toEqual(
    [zone, link, go, act, trash].toSorted((a, b) => a - b),
  );
  expect(html.slice(link, act)).toContain("</a>");
  expect(html.slice(zone, act).match(/<(a|button|select|input)\b/g)).toEqual([
    "<a",
    "<select",
    "<select",
  ]);
  expect(text).not.toContain(en.home.verified);
  const source = readFileSync(
    new URL("./HomeView.vue", import.meta.url),
    "utf8",
  );
  const rule = (selector: string) => {
    const at = source.indexOf(`\n${selector} {`);
    return source.slice(at, source.indexOf("}", at));
  };
  expect(rule(".zone")).toContain("position: relative");
  expect(rule(".row")).not.toContain("position: relative");
  expect(rule(".zone:has(.open:is(a, button, label)):hover")).toContain(
    "background",
  );
});

test("a row marks only a log that is not verified, with an icon that says why", async () => {
  const saved = meta({ ref: "abcdefghij", summary: summarize(report) });
  // Checked game data read by a plugin version that was not: supported, without the warning.
  const other = await home([
    { ...saved, header: { ...header, plugin: "2.9.9.9" } },
  ]);
  expect(other.html).toContain(`aria-label="${en.ui.supportedWhy}"`);
  expect(other.html).not.toContain(`aria-label="${en.ui.unverifiedWhy}"`);
  expect((await home([saved])).html).not.toMatch(/aria-label="[^"]*see why"/);
  const { html } = await home([
    { ...saved, header: { ...header, plugin: undefined } },
  ]);
  expect(html).toContain(`aria-label="${en.ui.unverifiedWhy}"`);
  const zone = html.slice(
    html.search(/class="zone(?: [^"]*)?"/),
    html.search(/class="[^"]*\bact\b/),
  );
  expect(zone.match(/<(a|button|select|input)\b/g)).toEqual([
    "<a",
    "<select",
    "<button",
    "<a",
    "<button",
    "<a",
    "<select",
  ]);
});

test("a chosen game version stays editable as a select, and offers all regions when the log lacks one", async () => {
  const { html } = await home([
    meta({
      ref: "abcdefghij",
      region: "TraditionalChinese",
      version: "7.3",
      header: { ...header, region: undefined },
      summary: summarize(report),
    }),
  ]);
  expect(html).toMatch(/<select class="picked(?: [^"]*)?"/);
  expect(html).toContain('value="TraditionalChinese|7.3"');
  expect(html).toContain('value="Global|7.3"');
});

// Reading a saved report's log again shows on its row; if that fails or stops, the saved report still opens there.
test("a saved report being read again is one row, and stays openable after the read fails or stops", async () => {
  const old = meta({ ref: "abcdefghij", analysis: ANALYSIS_VERSION - 1 });
  const file = new File(["x".repeat(10)], "Network_30307_20261207.log", {
    lastModified: 7,
  });
  const base = addFiles([], [file], [old]).entries[0] as Entry;
  const states: [Partial<Entry>, boolean, string][] = [
    [{ state: "reading", read: 5 }, false, "50%"],
    [{ state: "error", failure: "bad" }, true, "Could not read: bad"],
    [{ state: "done", partial: true, report }, true, en.home.stopped],
  ];
  for (const [change, opens, note] of states) {
    const { html, text } = await home([old], [{ ...base, ...change }]);
    expect(html.match(/<li class="row(?: [^"]*)?"/g)).toHaveLength(1);
    expect(html.includes('href="/r/abcdefghij"')).toBe(opens);
    expect(text).toContain(note);
  }
});

const zones = ["Test Arena", "Test Dungeon"].join(en.listSep);

// The note after choosing files names the row it means, the way the row shows it, and says what to do next.
test("a log already listed is named as its row shows it, with a way to open it; several are counted", async () => {
  const one = meta({ ref: "abcdefghij", summary: summarize(report) });
  const two = {
    ...one,
    id: "Network_30307_20261208.log|10|7",
    ref: "bcdefghijk",
  };
  const single = await home([one, two], [], {
    kind: "duplicate",
    keys: [one.id],
  });
  expect(single.html).toMatch(/class="[^"]*\bnotice\b[^"]*"[^>]*role="status"/);
  expect(single.text).toContain(en.home.duplicateOne.replace("{title}", zones));
  expect(single.text).toContain(en.home.viewReport);
  expect(single.text).not.toMatch(/size|modified/i);
  const both = await home([one, two], [], {
    kind: "duplicate",
    keys: [one.id, two.id],
  });
  expect(both.text).toContain(en.home.duplicateMany.replace("{n}", "2"));
  expect(both.text).not.toContain(en.home.viewReport);
  const updated = await home([one], [], { kind: "updated", keys: [one.id] });
  expect(updated.text).toContain(en.home.updatedOne.replace("{title}", zones));
});

// An older report says so with one small button by its game version; its tip says how to update it.
test("a report from an older analysis is marked by a button that explains how to update it, not a long label", async () => {
  const { html, text } = await home([
    meta({
      ref: "abcdefghij",
      analysis: ANALYSIS_VERSION - 1,
      summary: summarize(report),
    }),
  ]);
  expect(html).toContain('href="/r/abcdefghij"');
  expect(html).toContain(`aria-label="${en.stale.tipLabel}"`);
  expect(text).toContain(
    en.stale.tipTitle.replace("{v}", String(ANALYSIS_VERSION - 1)),
  );
  expect(text).toContain(en.stale.tipHow);
  expect(text).toContain(en.stale.pick);
  expect(html).toMatch(/<input type="file"/g);
  const game = html.search(/class="game(?: [^"]*)?"/);
  const tip = html.indexOf(`aria-label="${en.stale.tipLabel}"`, game);
  expect(tip).toBeGreaterThan(game);
  expect(tip).toBeLessThan(html.search(/class="go(?: [^"]*)?"/));
  expect(text).not.toContain("read the log again to update");
});

// The fights page puts the analysis mark by the fight's name, after the unverified mark, never in the details line.
test("a fight from an older analysis carries its mark beside the name, after the unverified mark", async () => {
  const { html } = await render(
    FightsView,
    {
      fights: listFights(groupFiles([report])),
      title: "",
      idle: 0,
      support: () => ({
        level: "unverified" as const,
        missing: ["version"],
        region: undefined,
        version: undefined,
      }),
    },
    () => 2,
  );
  const title = html.slice(
    html.search(/class="title-line(?: [^"]*)?"/),
    html.search(/class="meta(?: [^"]*)?"/),
  );
  const unverified = title.indexOf(en.ui.unverifiedWhy);
  const mark = title.indexOf(en.stale.mark.replace("{v}", "2"));
  expect(unverified).toBeGreaterThan(title.indexOf("</h2>"));
  expect(mark).toBeGreaterThan(unverified);
  expect(title).toContain(en.stale.tipHow);
});

// An older report shows its update mark by the game version on a desktop row and on a phone row, chosen or not.
test("an older report has its update mark in the desktop game column and the phone line, with or without a version", async () => {
  for (const version of ["7.3", ""]) {
    const { html } = await home([
      meta({
        ref: "abcdefghij",
        version,
        analysis: ANALYSIS_VERSION - 1,
        summary: summarize(report),
      }),
    ]);
    const label = `aria-label="${en.stale.tipLabel}"`;
    const sub = html.search(/class="sub(?: [^"]*)?"/);
    const game = html.search(/class="game(?: [^"]*)?"/);
    const go = html.search(/class="go(?: [^"]*)?"/);
    const inSub = html.slice(sub, game).includes(label);
    const inGame = html.slice(game, go).includes(label);
    expect([version, inSub, inGame]).toEqual([version, true, true]);
  }
});

test("the version picker offers every region, the one the log names first", async () => {
  const values = async (region: string | undefined) => {
    const { html } = await home([meta({ header: { ...header, region } })]);
    const picker = html.match(/<select[\s\S]*?<\/select>/)?.[0] ?? "";
    return [...picker.matchAll(/value="(\w+)\|/g)].map((m) => m[1]);
  };
  const order = async (region: string | undefined) => [
    ...new Set(await values(region)),
  ];
  expect(await order("Korean")).toEqual([
    "Korean",
    "Global",
    "TraditionalChinese",
    "Chinese",
  ]);
  expect(await order(undefined)).toEqual([
    "Global",
    "TraditionalChinese",
    "Chinese",
    "Korean",
  ]);
});

test("a guessed version is chosen in the picker and marked as a guess; the player's own choice replaces it", async () => {
  const guess = { region: "TraditionalChinese", version: "7.3" };
  const saved = meta({
    version: "",
    guess,
    header: { ...header, region: "Global" },
  });
  const auto = await home([saved]);
  expect(auto.html).toMatch(/<select class="picked(?: [^"]*)?"/);
  expect(auto.html).not.toMatch(/<select class="ask(?: [^"]*)?"/);
  // Beside the picker of a desktop row and of a phone row.
  expect(auto.html.split(`aria-label="${en.ui.guessedWhy}"`)).toHaveLength(3);
  const own = await home([{ ...saved, region: "Global", version: "7.5" }]);
  expect(own.html).not.toContain(en.ui.guessedWhy);
  expect(own.html).toMatch(/<select class="picked(?: [^"]*)?"/);
  // A guess in a shape this page does not know is no guess.
  const odd = { region: "Moon", version: "9.9" };
  expect((await home([{ ...saved, guess: odd }])).html).toContain(
    '<select class="ask"',
  );
});

test("a file that is not an ACT log has a row that says so, without a version to choose", async () => {
  const file = new File(["hello"], "notes.txt", { lastModified: 7 });
  const read = {
    ...(addFiles([], [file]).entries[0] as Entry),
    state: "done" as const,
    header: { ...header, records: 0, invalid: 1 },
  };
  const { html, text } = await home([], [read]);
  expect(text).toContain("notes.txt");
  expect(text).toContain(en.file.notAct);
  expect(html).not.toContain("<select");
});
