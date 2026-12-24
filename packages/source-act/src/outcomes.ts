import type { Encounter } from "./encounters";
import type { Director } from "./events";
import { timestampMs } from "./time";

export type Outcome = "clear" | "wipe" | "unknown";
export type EncounterOutcome = Readonly<{
  windowId: number;
  // The zone at the window's start (windowEncounters).
  zone: Encounter["zone"];
  // Line of the last 01 at or before the window's start, 0 if none: windows with one visit form a group.
  visit: number;
  outcome: Outcome;
}>;

// LogGuide line 33 (cactbot 36b206c): "Victory" 40000003 and "Victory (variant/criterion)" 40000002;
// "Fade out" 40000005 "(wipe)" and "Fade in" 4000000F, the guide's wipe regex since 6.2.
const SIGNALS: ReadonlyMap<number, Outcome> = new Map([
  [0x40000003, "clear"],
  [0x40000002, "clear"],
  [0x40000005, "wipe"],
  [0x4000000f, "wipe"],
]);
// Signals came 245 ms to 3.7 s after the end 260 in the 3.0.3.7 logs; 10 s is a margin, not a fitted bound.
const OUTCOME_GRACE_MS = 10000;

// Signals logged while a window is open are its own: the end 260 is back-dated, so victory and fade out come a few
// lines before it. Any victory makes a clear, else any fade a wipe. A window ended by 260 without a signal waits for
// the first one stamped <= end + OUTCOME_GRACE_MS; the next window, a 01, a later signal or the end of input stops the
// wait as unknown. Windows cut by a 01 or left open do not wait.
export function outcomeTracker(emit: (outcome: EncounterOutcome) => void) {
  let visit = 0;
  let pending:
    | { row: Omit<EncounterOutcome, "outcome">; endMs: number }
    | undefined;
  // The outcome the open window's signals give so far.
  let seen: Outcome | undefined;
  const flush = (outcome: Outcome = "unknown") => {
    if (pending) emit({ ...pending.row, outcome });
    pending = undefined;
  };
  return {
    // A 01, after the window it closes.
    zone(lineNumber: number) {
      flush();
      visit = lineNumber;
    },
    signal({ command }: Director, timeMs: number, open: boolean) {
      const outcome = SIGNALS.get(command);
      if (outcome === undefined) return;
      if (open) {
        if (seen !== "clear") seen = outcome;
      } else if (pending)
        flush(timeMs > pending.endMs + OUTCOME_GRACE_MS ? "unknown" : outcome);
    },
    close({ start, end, zone, endReason }: Encounter) {
      flush();
      const row = { windowId: start.lineNumber, zone, visit };
      const endMs =
        endReason === "combat-ended" && end
          ? timestampMs(end.timestamp)
          : undefined;
      if (seen === undefined && endMs !== undefined) pending = { row, endMs };
      else emit({ ...row, outcome: seen ?? "unknown" });
      seen = undefined;
    },
    finish: () => flush(),
  };
}
