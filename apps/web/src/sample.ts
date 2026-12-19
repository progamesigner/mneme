import type { Entry } from "./entry";

// The home page's sample: the made-up log of the tests, read by the worker like a chosen log, so the report always
// comes from the current analysis and needs no request. A fixed time keeps the file the same on every visit.
export const SAMPLE_NAME = "Mneme-sample.log";
const SAMPLE_TIME = Date.UTC(2026, 11, 13, 4);

// Loaded on demand: the generator stays out of the first page load but is precached for offline use.
export async function sampleFile(): Promise<File> {
  const { syntheticLog } = await import("./synthetic-log");
  return new File([syntheticLog()], SAMPLE_NAME, {
    lastModified: SAMPLE_TIME,
  });
}

// Adds the sample after the chosen files, waiting to be read; a list that has it already is returned as it is.
export function addSample(entries: readonly Entry[], file: File) {
  if (entries.some((e) => e.sample)) return entries;
  const entry: Entry = Object.freeze({
    file,
    state: "waiting",
    read: 0,
    header: undefined,
    report: undefined,
    partial: false,
    failure: undefined,
    failureKind: undefined,
    region: "",
    version: "",
    kept: undefined,
    savedAt: undefined,
    stale: undefined,
    sample: true,
  });
  return [...entries, entry];
}

// The file whose overview the sample opens on: none (everything) when it is the only log, so no filter shows.
export const overviewFile = (entries: readonly Entry[], index: number) =>
  entries.length > 1 ? index : undefined;
