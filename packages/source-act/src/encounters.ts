import type { Diagnostic } from "./envelope";
import type { ActEvent, ActEventItem } from "./events";

export type Mark = Readonly<{
  lineNumber: number;
  byteOffset: number;
  timestamp: string;
}>;

export type Encounter = Readonly<{
  zone: Readonly<{ id: number; name: string }> | undefined;
  start: Mark;
  end: Mark | undefined;
  endReason: "combat-ended" | "zone-changed" | "unterminated";
}>;

export type EncounterDiagnostic = Readonly<{
  lineNumber: number;
  byteOffset: number;
  code:
    | "duplicate-combat-start"
    | "combat-end-without-start"
    | "unknown-zone"
    | "unflagged-combat-change"
    | "unterminated-encounter";
}>;

export type EncounterItem =
  | Readonly<{ type: "encounter"; encounter: Encounter }>
  | Readonly<{
      type: "diagnostic";
      diagnostic: Diagnostic | EncounterDiagnostic;
    }>;

type Zone = Encounter["zone"];

const mark = ({ lineNumber, byteOffset, timestamp }: Mark): Mark =>
  Object.freeze({ lineNumber, byteOffset, timestamp });

const encounter = (
  zone: Zone,
  start: Mark,
  end: Mark | undefined,
  endReason: Encounter["endReason"],
): EncounterItem =>
  Object.freeze({
    type: "encounter",
    encounter: Object.freeze({ zone, start, end, endReason }),
  });

const problem = (at: Mark, code: EncounterDiagnostic["code"]): EncounterItem =>
  Object.freeze({
    type: "diagnostic",
    diagnostic: Object.freeze({
      lineNumber: at.lineNumber,
      byteOffset: at.byteOffset,
      code,
    }),
  });

export type Scanned =
  | EncounterItem
  | Readonly<{ type: "pass"; event: ActEvent; window: Mark | undefined }>;

// Shared state machine. Events that `pass` selects are re-emitted with the window open at them.
export function* scanEncounters(
  items: Iterable<ActEventItem>,
  pass: (event: ActEvent) => boolean,
): Generator<Scanned, void, undefined> {
  let zone: Zone;
  let open: { start: Mark; zone: Zone } | undefined;

  for (const item of items) {
    if (item.type === "diagnostic") {
      yield item;
      continue;
    }
    const { event } = item;
    if (pass(event)) {
      yield Object.freeze({ type: "pass", event, window: open?.start });
    }
    if (event.type === "change-zone") {
      if (open) {
        yield encounter(open.zone, open.start, mark(event), "zone-changed");
        open = undefined;
      }
      zone = Object.freeze({ id: event.zoneId, name: event.zoneName });
    } else if (event.type === "in-combat") {
      // gameChanged says whether this line moved inGameCombat; a repeat with it unset is normal.
      const transition = event.inGameCombat !== (open !== undefined);
      if (event.inGameCombat && open) {
        if (event.gameChanged) yield problem(event, "duplicate-combat-start");
      } else if (event.inGameCombat) {
        open = { start: mark(event), zone };
        if (zone === undefined) yield problem(event, "unknown-zone");
      } else if (open) {
        yield encounter(open.zone, open.start, mark(event), "combat-ended");
        open = undefined;
      } else if (event.gameChanged) {
        yield problem(event, "combat-end-without-start");
      }
      if (transition && !event.gameChanged)
        yield problem(event, "unflagged-combat-change");
    }
  }
  if (open) {
    yield encounter(open.zone, open.start, undefined, "unterminated");
    yield problem(open.start, "unterminated-encounter");
  }
}

// Opens at a 260 with inGameCombat 1; closes at 260 with 0 or at an intervening 01.
export function* windowEncounters(
  items: Iterable<ActEventItem>,
): Generator<EncounterItem, void, undefined> {
  for (const item of scanEncounters(items, () => false)) {
    if (item.type !== "pass") yield item;
  }
}
