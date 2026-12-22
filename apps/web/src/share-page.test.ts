import { expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "./format";
import en from "./locales/en.json";
import zhTW from "./locales/zh-TW.json";
import { fightMemberNumbers } from "./members";
import PullView from "./PullView.vue";
import {
  buildReport,
  type FileWindow,
  groupFiles,
  type Report,
} from "./report";
import type { SliceScope } from "./report-slice";
import {
  decodeShare,
  encodeShare,
  importShareKey,
  payloadText,
  sharePayload,
} from "./share";
import fileBlob from "./share-fixtures/v1-file.blob.txt?raw";
import fileKey from "./share-fixtures/v1-file.key.txt?raw";
import windowBlob from "./share-fixtures/v1-window.blob.txt?raw";
import windowKey from "./share-fixtures/v1-window.key.txt?raw";
import { shareEntry, sharePlacePath } from "./share-flow";
import { syntheticLog } from "./synthetic-log";
import { listFights } from "./trends";

vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const report = buildReport([new TextEncoder().encode(syntheticLog())]);
const names = Object.values(report.names).filter((n) => n.length > 2);
// The time of day each pull started on the sharer's clock, as the page writes one (h:mm).
const clocks = report.windows.map((w) => {
  const d = new Date(w.startMs);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
});

// Every page of a shared report as its viewer can open it: each pull, each member's page and each death recap,
// labelled as App.vue labels a share (character name when the share has one, else the member number).
async function* pages(
  shared: Report,
  locale: "en" | "zh-TW",
  timeOfDay: boolean,
) {
  const fights = listFights(groupFiles([shared]));
  for (const [f, fight] of fights.entries()) {
    const numbers = fightMemberNumbers(
      fight.pulls.map((p) => p.window.rows),
      shared.fightNumbers,
    );
    const label = (player: number) =>
      shared.names[player] ?? `Player ${numbers.get(player) ?? player}`;
    for (const pull of fight.pulls) {
      const window = pull.window as FileWindow;
      const people = [undefined, ...window.rows.map((r) => r.player)];
      const deaths = [undefined, ...window.deaths.map((_, i) => i)];
      for (const person of people)
        for (const death of person === undefined ? deaths : [undefined]) {
          const app = createSSRApp({
            render: () =>
              h(PullView, {
                window,
                fight,
                fights,
                label,
                person,
                death,
              }),
          });
          app.use(
            createI18n({
              legacy: false,
              locale,
              fallbackLocale: "en",
              messages: { en, "zh-TW": zhTW },
              missingWarn: false,
              fallbackWarn: false,
            }),
          );
          app.provide(TIME_OF_DAY, () => timeOfDay);
          app.provide(SHOW_NAMES, () => true);
          const member = person === undefined ? undefined : numbers.get(person);
          yield {
            html: await renderToString(app),
            path: sharePlacePath("30-AbCdEfGhIjKlMnOpQrStUv", {
              fight: f + 1,
              pull: pull.number,
              ...(member === undefined ? {} : { member }),
            }),
          };
        }
    }
  }
}

const roundTrip = async (scope: SliceScope) => {
  const { blob, key } = await encodeShare(sharePayload(report, scope, false));
  const decoded = await decodeShare(blob, await importShareKey(key));
  return { decoded, text: payloadText(decoded) };
};

test("a share by number holds and shows no character name or time of day: content, addresses, labels, file name", async () => {
  expect(names.length).toBeGreaterThan(5);
  const pull = report.windows.find((w) => w.status === "summary");
  for (const scope of [
    { kind: "file" },
    { kind: "window", windowId: pull?.windowId ?? -1 },
  ] satisfies SliceScope[]) {
    const { decoded, text } = await roundTrip(scope);
    for (const name of names) expect(text).not.toContain(name);
    expect(shareEntry(decoded).file.name).toBe("");
    let shown = 0;
    for await (const { html, path } of pages(decoded.report, "en", false)) {
      shown++;
      // The whole page, attributes (aria-label, title) included.
      for (const name of names) expect(html).not.toContain(name);
      for (const clock of clocks) expect(html).not.toContain(clock);
      expect(html).toContain("Player ");
      expect(path).toMatch(/^\/s\/[\w-]+\/\d+\/\d+(\/p\d+)?$/);
    }
    expect(shown).toBeGreaterThan(8);
  }
});

const fixture = async (blob: string, key: string) =>
  decodeShare(
    Uint8Array.from(atob(blob.trim()), (c) => c.charCodeAt(0)),
    await importShareKey(key.trim()),
  );

// Shares made by the first format and analysis version, before raidwides kept each member's hits, still open.
test.each([
  ["a pull", windowBlob, windowKey],
  ["a whole log", fileBlob, fileKey],
])(
  "an old share of %s opens on every page with no broken values",
  async (_, blob, key) => {
    const payload = await fixture(blob, key);
    expect(payload.analysisVersion).toBe(1);
    let shown = 0;
    for await (const { html } of pages(
      payload.report,
      "zh-TW",
      payload.names,
    )) {
      shown++;
      const text = html.replace(/<[^>]*>/g, " ");
      expect(text).not.toMatch(/undefined|NaN|\[object|\{[a-z]+\}/);
    }
    expect(shown).toBeGreaterThan(5);
  },
);
