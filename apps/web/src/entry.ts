import type { LogHeader } from "@review/source-act";
import type { Report } from "./report";

// One entry per chosen file, in reading order; replaced as a whole on every change.
export type Entry = Readonly<{
  file: File;
  state: "waiting" | "reading" | "done" | "error";
  read: number;
  header: LogHeader | undefined;
  report: Report | undefined;
  // True while report holds only the windows read so far, and after reading was stopped part way.
  partial: boolean;
  failure: string | undefined;
  // lost: the worker stopped answering or was killed; memory: it ran out of memory (RangeError).
  failureKind: "lost" | "memory" | undefined;
  // Set by the user for this visit only; they decide whether results show as verified, not the numbers.
  region: string;
  version: string;
}>;

// The plugin's region setting names; others are shown as written.
export const REGIONS = ["Global", "TraditionalChinese", "Chinese", "Korean"];
