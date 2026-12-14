import { err, ok, type Result } from "true-myth/result";
import type { Tagged } from "type-fest";

export type ActorId = Tagged<number, "ActorId">;
export type Damage = Readonly<{
  actor: ActorId;
  timeMs: number;
  amount: number;
}>;
export type Row = Readonly<{ actor: ActorId; damage: number; dps: number }>;
export type Summary = Readonly<{
  damage: number;
  dps: number;
  rows: readonly Row[];
}>;

// The range is [start,end) unless endInclusive, which makes it [start,end+graceMs]; either way the
// denominator is (end-start) seconds. Each member without damage gets a row with 0 after the others.
export function summarize(
  events: readonly Damage[],
  startMs: number,
  endMs: number,
  endInclusive = false,
  graceMs = 0,
  members: readonly ActorId[] = [],
): Result<Summary, "invalid-window" | "invalid-event"> {
  if (
    !Number.isSafeInteger(startMs) ||
    !Number.isSafeInteger(endMs) ||
    startMs >= endMs
  )
    return err("invalid-window");
  const totals = new Map<ActorId, number>();
  let damage = 0;
  for (const event of events) {
    if (
      !Number.isSafeInteger(event.timeMs) ||
      !Number.isSafeInteger(event.amount) ||
      event.amount < 0
    )
      return err("invalid-event");
    if (event.timeMs < startMs) continue;
    if (endInclusive ? event.timeMs > endMs + graceMs : event.timeMs >= endMs)
      continue;
    totals.set(event.actor, (totals.get(event.actor) ?? 0) + event.amount);
    damage += event.amount;
    if (!Number.isSafeInteger(damage)) return err("invalid-event");
  }
  for (const actor of members) if (!totals.has(actor)) totals.set(actor, 0);
  const seconds = (endMs - startMs) / 1000;
  const rows = Array.from(totals, ([actor, value]) =>
    Object.freeze({ actor, damage: value, dps: value / seconds }),
  ).sort((a, b) => b.damage - a.damage);
  return ok(
    Object.freeze({ damage, dps: damage / seconds, rows: Object.freeze(rows) }),
  );
}

// The end 260 can be stamped earlier than damage rows logged before it (up to 486 ms seen).
export const END_GRACE_MS = 500;

export type WindowInput =
  | Readonly<{
      type: "damage";
      windowId: number;
      actor: ActorId;
      timeMs: number;
      amount: number;
    }>
  // A party member during the window; listed with 0 damage if no damage row names it.
  | Readonly<{ type: "member"; windowId: number; actor: ActorId }>
  | Readonly<{
      type: "window";
      windowId: number;
      startMs: number;
      endMs: number | undefined;
    }>;
export type WindowResult = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number | undefined;
  skills: Readonly<
    | { status: "summary"; summary: Summary }
    // No damage row arrived for this window (members alone do not count); nothing is known about skills.
    | { status: "no-skill-data" }
    // Unterminated, empty or inverted window, or a bad damage row: no trustworthy denominator.
    | { status: "invalid"; reason: "invalid-window" | "invalid-event" }
  >;
}>;

// Damage rows arrive before their window, which comes at its end. Only the open window's rows are held.
export function* summarizeWindows(
  items: Iterable<WindowInput>,
): Generator<WindowResult, void, undefined> {
  const pending = new Map<number, Damage[]>();
  const members = new Map<number, ActorId[]>();
  for (const item of items) {
    if (item.type === "member") {
      const list = members.get(item.windowId) ?? [];
      list.push(item.actor);
      members.set(item.windowId, list);
      continue;
    }
    if (item.type === "damage") {
      const list = pending.get(item.windowId) ?? [];
      list.push(item);
      pending.set(item.windowId, list);
      continue;
    }
    const rows = pending.get(item.windowId);
    pending.delete(item.windowId);
    const party = members.get(item.windowId);
    members.delete(item.windowId);
    const { windowId, startMs, endMs } = item;
    let skills: WindowResult["skills"];
    if (rows === undefined) skills = { status: "no-skill-data" };
    else {
      const result =
        endMs === undefined
          ? err("invalid-window" as const)
          : summarize(rows, startMs, endMs, true, END_GRACE_MS, party);
      skills = result.isOk
        ? { status: "summary", summary: result.value }
        : { status: "invalid", reason: result.error };
    }
    // An empty window with a bad span is still invalid, not "no data".
    if (
      skills.status === "no-skill-data" &&
      (endMs === undefined || !(startMs < endMs))
    )
      skills = { status: "invalid", reason: "invalid-window" };
    yield Object.freeze({
      windowId,
      startMs,
      endMs,
      skills: Object.freeze(skills),
    });
  }
}
export * from "./series";
