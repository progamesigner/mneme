import { afterEach, expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { addFiles } from "./entry";
import HomeView from "./HomeView.vue";
import en from "./locales/en.json";
import { readBatch, type WorkerMessage } from "./read-batch";
import { buildReport } from "./report";
import { addSample, SAMPLE_NAME, sampleFile } from "./sample";
import { syntheticLog } from "./synthetic-log";

afterEach(() => vi.unstubAllGlobals());

// What the worker does with a chosen file, with the file read through Blob.slice.
async function readAsWorker(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const messages: WorkerMessage[] = [];
  readBatch(
    { files: [file], players: [] },
    (_, start, end) => bytes.slice(start, end),
    (m) => messages.push(m),
  );
  return messages;
}

// The sample is the made-up log that analysis-version.test.ts pins, read by the same worker code as a chosen log, so
// its report always comes from the current analysis.
test("the sample report is the synthetic log read by the current analysis, without any request", async () => {
  const fetch = vi.fn(() => Promise.reject(Error("no request expected")));
  vi.stubGlobal("fetch", fetch);
  const file = await sampleFile();
  expect(file.name).toBe(SAMPLE_NAME);
  expect(await file.text()).toBe(syntheticLog());
  const done = (await readAsWorker(file)).find((m) => m.type === "done");
  expect(done?.type).toBe("done");
  const report = done?.type === "done" ? done.report : undefined;
  expect(JSON.stringify(report)).toBe(
    JSON.stringify(buildReport([new TextEncoder().encode(syntheticLog())])),
  );
  expect(report?.windows.filter((w) => w.status === "summary").length).toBe(3);
  expect(fetch).not.toHaveBeenCalled();
});

// The sample sits on the file list like a chosen log, marked so the page neither saves nor adds it twice.
test("the sample is added once, marked, after the files already chosen", async () => {
  const file = await sampleFile();
  const chosen = addFiles([], [new File(["x"], "Network_1.log")]).entries;
  const once = addSample(chosen, file);
  expect(once.map((e) => [e.file.name, e.sample ?? false])).toEqual([
    ["Network_1.log", false],
    [SAMPLE_NAME, true],
  ]);
  expect(once[1]?.state).toBe("waiting");
  expect(addSample(once, await sampleFile())).toBe(once);
});

async function homeText() {
  const app = createSSRApp({
    render: () =>
      h(HomeView, {
        entries: [],
        hidden: new Set<string>(),
        duplicates: 0,
        saved: [],
        savedStatus: "ready",
        savedProblem: undefined,
        shareCount: 0,
        deleted: undefined,
      }),
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  return renderToString(app);
}

test("the home page offers the sample next to choosing a file", async () => {
  const html = await homeText();
  expect(html).toMatch(/<button[^>]*>\s*See a sample report\s*<\/button>/);
  expect(html.indexOf("See a sample report")).toBeGreaterThan(
    html.indexOf("Choose files"),
  );
  expect(html).toContain("made-up log");
});
