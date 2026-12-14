import { type LogHeader, readHeader } from "@review/source-act";
import { buildReport } from "./report";

// Worker-only API; the DOM lib that this package compiles with does not declare it.
type Reader = { readAsArrayBuffer(blob: Blob): ArrayBuffer };
declare const FileReaderSync: new () => Reader;

// Files are read in order; players carries actor id to number pairs so numbers stay the same across files.
export type WorkerRequest = Readonly<{
  files: readonly File[];
  players: readonly (readonly [number, number])[];
}>;
export type WorkerMessage =
  | { type: "progress"; file: number; bytes: number }
  // report is undefined when the header does not look like an ACT log; the rest of that file is not read.
  | {
      type: "done";
      file: number;
      header: LogHeader;
      report: ReturnType<typeof buildReport> | undefined;
      players: [number, number][];
    }
  | { type: "error"; file: number; message: string };

// 4 MiB slices read about 30% faster than 1 MiB in the remote browser.
const CHUNK = 4 << 20;
const HEAD = 64 << 10;
// Each progress message repaints the page, which slows parsing in a CPU-starved browser (200 ms: 2x; 500 ms is less).
const PROGRESS_MS = 500;
const post = (message: WorkerMessage) => postMessage(message);

// Reads the file lazily, one slice per step, so memory does not grow with the file.
function* slices(file: File, index: number, reader: Reader) {
  let reported = performance.now();
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    yield new Uint8Array(
      reader.readAsArrayBuffer(file.slice(offset, offset + CHUNK)),
    );
    const now = performance.now();
    if (now - reported < PROGRESS_MS) continue;
    reported = now;
    post({
      type: "progress",
      file: index,
      bytes: Math.min(offset + CHUNK, file.size),
    });
  }
}

addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const players = new Map(event.data.players);
  const reader = new FileReaderSync();
  event.data.files.forEach((file, index) => {
    try {
      const head = new Uint8Array(
        reader.readAsArrayBuffer(file.slice(0, HEAD)),
      );
      const header = readHeader(head, file.size <= HEAD);
      // A few broken lines can occur in a real log; a file of mostly non-ACT lines is not read further.
      const report =
        header.records > header.invalid
          ? buildReport(slices(file, index, reader), players)
          : undefined;
      post({
        type: "done",
        file: index,
        header,
        report,
        players: [...players],
      });
    } catch (error) {
      post({ type: "error", file: index, message: String(error) });
    }
  });
});
