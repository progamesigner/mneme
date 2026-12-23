import { type LogHeader, readHeader } from "@review/source-act";
import { type Game, guessGame } from "./detect";
import {
  type ActorReport,
  buildActorReport,
  numberReport,
  type Report,
} from "./report";

// Files are read in order; players carries actor id to number pairs so numbers stay the same across files.
// File in the worker; the tests pass plain sizes with their own read.
export type BatchFile = Readonly<{ size: number }>;
export type WorkerRequest<F extends BatchFile = File> = Readonly<{
  files: readonly F[];
  players: readonly (readonly [number, number])[];
}>;
export type WorkerMessage =
  | { type: "progress"; file: number; bytes: number }
  // The windows read so far, while the file is still being read; done replaces it. players numbers this report.
  | {
      type: "partial";
      file: number;
      header: LogHeader;
      guess: Game | undefined;
      report: Report;
      players: [number, number][];
    }
  // report is undefined when the header does not look like an ACT log; the rest of that file is not read.
  // actors is the same report by actor id, which does not depend on the files before it; the page saves it.
  | {
      type: "done";
      file: number;
      header: LogHeader;
      guess: Game | undefined;
      report: Report | undefined;
      actors: ActorReport | undefined;
      players: [number, number][];
    }
  // players numbers the partial report kept on the page (or the batch's numbers before this file when none was sent).
  | {
      type: "error";
      file: number;
      message: string;
      // A RangeError: an allocation failed, so reading fewer files at once may help.
      memory: boolean;
      players: [number, number][];
    };

// 4 MiB slices read about 30% faster than 1 MiB in browser measurements.
const CHUNK = 4 << 20;
const HEAD = 64 << 10;
// Each progress message repaints the page, which slows parsing in a CPU-starved browser (200 ms: 2x; 500 ms is less).
const PROGRESS_MS = 500;
// A snapshot is rebuilt and copied to the page as a whole, so it is sent at most once a second.
const PARTIAL_MS = 1000;
// The page decodes a snapshot in about the time the worker took to build and send it, so the next
// one waits ten times that (a 358 MiB log: up to 450 ms each on a CPU slowed 4x).
const PARTIAL_SPACING = 10;
type Read<F> = (file: F, start: number, end: number) => Uint8Array;
type Post = (message: WorkerMessage) => void;

// Reads the file lazily, one slice per step, so memory does not grow with the file.
function* slices<F extends BatchFile>(
  file: F,
  index: number,
  read: Read<F>,
  post: Post,
  chunk: number,
) {
  let reported = performance.now();
  for (let offset = 0; offset < file.size; offset += chunk) {
    yield read(file, offset, Math.min(offset + chunk, file.size));
    const now = performance.now();
    if (now - reported < PROGRESS_MS) continue;
    reported = now;
    post({
      type: "progress",
      file: index,
      bytes: Math.min(offset + chunk, file.size),
    });
  }
}

// The region and version all of a report's fights are from, as far as they are certain.
function guessOf(worlds: ReadonlyMap<number, number>, report: Report) {
  if (report.windows.length === 0) return undefined;
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const { startMs, durationMs } of report.windows) {
    start = Math.min(start, startMs);
    end = Math.max(end, startMs + (durationMs ?? 0));
  }
  return guessGame(worlds.values(), start, end);
}

// Reads the files in order with one shared player map and posts progress, partial reports and results.
export function readBatch<F extends BatchFile>(
  request: WorkerRequest<F>,
  read: Read<F>,
  post: Post,
  chunk = CHUNK,
) {
  const players = new Map(request.players);
  request.files.forEach((file, index) => {
    let kept = [...players];
    try {
      const head = read(file, 0, Math.min(HEAD, file.size));
      const header = readHeader(head, file.size <= HEAD);
      // A few broken lines can occur in a real log; a file of mostly non-ACT lines is not read further.
      // The first finished window is shown at once, later ones at most every PARTIAL_MS or slower.
      let shown = Number.NEGATIVE_INFINITY;
      let wait = PARTIAL_MS;
      const worlds = new Map<number, number>();
      const actors =
        header.records > header.invalid
          ? buildActorReport(
              slices(file, index, read, post, chunk),
              (snapshot) => {
                const now = performance.now();
                if (now - shown < wait) return;
                shown = now;
                // A copy keeps the numbers the final report gives players seen only in deaths or revives.
                const copy = new Map(players);
                const report = numberReport(snapshot(), copy);
                kept = [...copy];
                post({
                  type: "partial",
                  file: index,
                  header,
                  guess: guessOf(worlds, report),
                  report,
                  players: kept,
                });
                wait = Math.max(
                  PARTIAL_MS,
                  PARTIAL_SPACING * (performance.now() - now),
                );
              },
              (player, worldId) => worlds.set(player, worldId),
            )
          : undefined;
      const report = actors && numberReport(actors, players);
      post({
        type: "done",
        file: index,
        header,
        guess: report && guessOf(worlds, report),
        report,
        actors,
        players: [...players],
      });
    } catch (error) {
      // The page keeps the last partial report, so later files go on from its numbers.
      players.clear();
      for (const [actor, n] of kept) players.set(actor, n);
      post({
        type: "error",
        file: index,
        message: String(error),
        memory: error instanceof RangeError,
        players: kept,
      });
    }
  });
}
