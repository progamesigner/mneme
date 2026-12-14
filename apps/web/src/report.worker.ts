import { buildReport } from "./report";

// Worker-only API; the DOM lib that this package compiles with does not declare it.
declare const FileReaderSync: new () => {
  readAsArrayBuffer(blob: Blob): ArrayBuffer;
};

export type WorkerMessage =
  | { type: "progress"; bytes: number }
  | { type: "done"; report: ReturnType<typeof buildReport> }
  | { type: "error"; message: string };

// 4 MiB slices read about 30% faster than 1 MiB in the remote browser.
const CHUNK = 4 << 20;
// Each progress message repaints the page, which slows parsing in a CPU-starved browser (200 ms: 2x; 500 ms is less).
const PROGRESS_MS = 500;
const post = (message: WorkerMessage) => postMessage(message);

// Reads the file lazily, one slice per step, so memory does not grow with the file.
function* slices(file: File) {
  const reader = new FileReaderSync();
  let reported = performance.now();
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    yield new Uint8Array(
      reader.readAsArrayBuffer(file.slice(offset, offset + CHUNK)),
    );
    const now = performance.now();
    if (now - reported < PROGRESS_MS) continue;
    reported = now;
    post({ type: "progress", bytes: Math.min(offset + CHUNK, file.size) });
  }
}

addEventListener("message", (event: MessageEvent<File>) => {
  try {
    post({ type: "done", report: buildReport(slices(event.data)) });
  } catch (error) {
    post({ type: "error", message: String(error) });
  }
});
