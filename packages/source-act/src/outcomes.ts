import { type Encounter, scanEncounters } from "./encounters";
import type { ActEvent, ActEventItem } from "./events";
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
const VICTORY = new Set([0x40000003, 0x40000002]);
const WIPE = new Set([0x40000005, 0x4000000f]);
// Signals came 245 ms to 3.7 s after the end 260 in the 3.0.3.7 logs; 10 s is a margin, not a fitted bound.
export const OUTCOME_GRACE_MS = 10000;

// Shared by encounterOutcomes and summarizeLog. Signals logged while a window is open are its own: the end 260 is
// back-dated, so victory and fade out come a few lines before it. Any victory makes a clear, else any fade a wipe.
// A window ended by 260 without a signal waits for the first one stamped <= end + OUTCOME_GRACE_MS; the next
// window, a 01, a later signal or the end of input stops the wait as unknown. Windows cut by a 01 or left open
// do not wait.
export function outcomeTracker() {
  // 01 line numbers, ascending.
  const visits: number[] = [];
  let pending:
    | { encounter: Encounter; endMs: number; visit: number }
    | undefined;
  // Signals seen in the open window, by its start line.
  let seen = { window: 0, victory: false, wipe: false };
  const make = (encounter: Encounter, visit: number, outcome: Outcome) =>
    Object.freeze({
      windowId: encounter.start.lineNumber,
      zone: encounter.zone,
      visit,
      outcome,
    });
  const visitOf = (line: number) => {
    for (let i = visits.length - 1; i >= 0; i--)
      if ((visits[i] as number) <= line) return visits[i] as number;
    return 0;
  };
  const flush = (out: EncounterOutcome[], outcome: Outcome = "unknown") => {
    if (pending === undefined) return;
    out.push(make(pending.encounter, pending.visit, outcome));
    pending = undefined;
  };
  return {
    // A passed event with the start line of the window open at it, if any.
    event(event: ActEvent, open: number | undefined, out: EncounterOutcome[]) {
      if (event.type === "change-zone") {
        flush(out);
        visits.push(event.lineNumber);
        return;
      }
      if (event.type !== "director") return;
      const victory = VICTORY.has(event.command);
      const signal = victory || WIPE.has(event.command);
      // A waiting window is flushed when the open one closes or a 01 comes, so this only records.
      if (open !== undefined) {
        if (!signal) return;
        if (seen.window !== open)
          seen = { window: open, victory: false, wipe: false };
        if (victory) seen.victory = true;
        else seen.wipe = true;
        return;
      }
      if (pending === undefined || !signal) return;
      const t = timestampMs(event.timestamp);
      if (t === undefined) return;
      if (t > pending.endMs + OUTCOME_GRACE_MS) return flush(out);
      flush(out, victory ? "clear" : "wipe");
    },
    close(encounter: Encounter, out: EncounterOutcome[]) {
      flush(out);
      const visit = visitOf(encounter.start.lineNumber);
      const own = seen.window === encounter.start.lineNumber ? seen : undefined;
      const endMs =
        encounter.endReason === "combat-ended" && encounter.end
          ? timestampMs(encounter.end.timestamp)
          : undefined;
      if (own?.victory) out.push(make(encounter, visit, "clear"));
      else if (own?.wipe) out.push(make(encounter, visit, "wipe"));
      else if (endMs === undefined) out.push(make(encounter, visit, "unknown"));
      else pending = { encounter, endMs, visit };
    },
    finish: (out: EncounterOutcome[]) => flush(out),
  };
}

// One outcome per window, in the order the waits end (window order). Rules: docs/architecture.md.
export function* encounterOutcomes(
  items: Iterable<ActEventItem>,
): Generator<EncounterOutcome, void, undefined> {
  const tracker = outcomeTracker();
  const out: EncounterOutcome[] = [];
  for (const item of scanEncounters(
    items,
    (e) => e.type === "director" || e.type === "change-zone",
  )) {
    if (item.type === "pass") {
      tracker.event(item.event, item.window?.lineNumber, out);
    } else if (item.type === "encounter") tracker.close(item.encounter, out);
    yield* out;
    out.length = 0;
  }
  tracker.finish(out);
  yield* out;
}
