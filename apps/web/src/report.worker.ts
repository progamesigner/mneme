import { buildReport } from "./report";

// Worker-only API; the DOM lib that this package compiles with does not declare it.
declare const FileReaderSync: new () => {
  readAsArrayBuffer(blob: Blob): ArrayBuffer;
};

export type WorkerMessage =
  | { type: "progress"; bytes: number }
  | { type: "done"; report: ReturnType<typeof buildReport> }
  | { type: "error"; message: string };

const CHUNK = 1 << 20;
const post = (message: WorkerMessage) => postMessage(message);

// Reads the file lazily, one slice per step, so memory does not grow with the file.
function* slices(file: File) {
  const reader = new FileReaderSync();
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    yield new Uint8Array(
      reader.readAsArrayBuffer(file.slice(offset, offset + CHUNK)),
    );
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
