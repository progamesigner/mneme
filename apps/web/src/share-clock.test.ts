import { expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "./format";
import en from "./locales/en.json";
import PullView from "./PullView.vue";
import {
  buildReport,
  type FileWindow,
  groupFiles,
  type Report,
} from "./report";
import SessionView from "./SessionView.vue";
import {
  decodeShare,
  importShareKey,
  parsePayload,
  payloadText,
  type SharePayload,
  sharePayload,
} from "./share";
import windowBlob from "./share-fixtures/v1-window.blob.txt?raw";
import windowKey from "./share-fixtures/v1-window.key.txt?raw";
import { firstPullOf, shareEntry } from "./share-flow";
import { syntheticLog } from "./synthetic-log";
import { listFights } from "./trends";

// Pages with a window or media query read them while rendering; the server renderer has neither.
vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const report = buildReport([new TextEncoder().encode(syntheticLog())]);

// The text of the overview and every pull page of a shared report, as the viewer renders them.
async function rendered(shared: Report, timeOfDay: boolean, firstPull = 1) {
  const fights = listFights(groupFiles([shared]), firstPull);
  const pulls = fights.flatMap((f) => f.pulls.map((p) => ({ f, p })));
  const app = createSSRApp({
    render: () => [
      h(SessionView, {
        fights,
        files: [""],
        idle: 0,
        labelIn: () => (n: number) => `Player ${n}`,
      }),
      ...pulls.map(({ f, p }) =>
        h(PullView, {
          window: p.window as FileWindow,
          fight: f,
          fights,
          label: (n: number) => `Player ${n}`,
        }),
      ),
    ],
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => timeOfDay);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  return {
    html,
    text: html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " "),
    starts: shared.windows.map((w) => w.startMs),
  };
}

// A clock time as the page writes one: hours and minutes with two digits each (12:05, 12:05:09).
const CLOCK = /\b\d{2}:\d{2}\b/g;
const clockFormats = (ms: number) =>
  [
    { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
    { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" },
  ].map((o) =>
    new Intl.DateTimeFormat("en", o as Intl.DateTimeFormatOptions).format(ms),
  );

test("a share without names renders each pull's date and no clock time anywhere", async () => {
  for (const scope of [
    { kind: "file" as const },
    { kind: "window" as const, windowId: report.windows[0]?.windowId ?? 0 },
  ]) {
    const shared = shareEntry(sharePayload(report, scope, false)).report;
    if (!shared) throw new Error("no report");
    const { text, starts } = await rendered(shared, false);
    expect(text.length).toBeGreaterThan(1000);
    expect(text.match(CLOCK)).toBeNull();
    for (const start of starts)
      for (const clock of clockFormats(start))
        expect(text).not.toContain(clock);
    // Each pull's date shows, as the date the sharer's clock showed (UTC of the moved start).
    const date = new Intl.DateTimeFormat("en", {
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(starts[0] ?? 0);
    expect(text).toContain(date);
  }
});

test("a share with names renders the time of each pull, as the local page does", async () => {
  const shared = shareEntry(
    sharePayload(report, { kind: "file" }, true),
  ).report;
  if (!shared) throw new Error("no report");
  const { text } = await rendered(shared, true);
  expect(text.match(CLOCK)?.length).toBeGreaterThan(0);
});

// The viewer numbers a pull share's pull as the sharer's page did, and Pull 1 for shares made before the number.
test("a pull share shows the pull's number from the sharer's page", async () => {
  const fight = listFights(groupFiles([report])).find(
    (f) => f.pulls.length > 1,
  );
  const second = fight?.pulls[1];
  if (!second) throw new Error("no second pull");
  const scope = { kind: "window" as const, windowId: second.window.windowId };
  const sent = sharePayload(report, scope, false, undefined, second.number);
  const payload = parsePayload(payloadText(sent));
  expect(payload.pullNumber).toBe(2);
  const shared = shareEntry(payload).report;
  if (!shared) throw new Error("no report");
  const { text, html } = await rendered(shared, false, firstPullOf(payload));
  expect(text).toContain("Boss pull 2");
  expect(text).not.toContain("Boss pull 1");
  // The member table finds the shown pull by its place in the fight, not by its number.
  expect(html).toContain("this pull ranks 1 of 1");

  const old: SharePayload = await decodeShare(
    Uint8Array.from(atob(windowBlob.trim()), (c) => c.charCodeAt(0)),
    await importShareKey(windowKey.trim()),
  );
  expect(old.pullNumber).toBeUndefined();
  const oldReport = shareEntry(old).report;
  if (!oldReport) throw new Error("no report");
  const before = await rendered(oldReport, false, firstPullOf(old));
  expect(before.text).toMatch(/ pull 1\b/);
});
