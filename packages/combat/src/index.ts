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

type ClosedWindow = Extract<WindowInput, { type: "window" }>;

// The result of a window that closed with these damage rows (undefined when none came) and party members.
export function windowResult(
  { windowId, startMs, endMs }: Omit<ClosedWindow, "type">,
  rows: readonly Damage[] | undefined,
  members: readonly ActorId[],
): WindowResult {
  const summary =
    endMs === undefined
      ? err("invalid-window" as const)
      : summarize(rows ?? [], startMs, endMs, true, END_GRACE_MS, members);
  // An empty window with a bad span is still invalid, not "no data".
  const skills: WindowResult["skills"] = summary.isErr
    ? { status: "invalid", reason: summary.error }
    : rows === undefined
      ? { status: "no-skill-data" }
      : { status: "summary", summary: summary.value };
  return Object.freeze({
    windowId,
    startMs,
    endMs,
    skills: Object.freeze(skills),
  });
}

function push<T>(lists: Map<number, T[]>, key: number, item: T) {
  const list = lists.get(key);
  if (list) list.push(item);
  else lists.set(key, [item]);
}

// Each window with the rows and members that came for it. They arrive before their window, which comes at its end; only
// the open window's are held.
export function* closedWindows(items: Iterable<WindowInput>) {
  const rows = new Map<number, Damage[]>();
  const members = new Map<number, ActorId[]>();
  for (const item of items) {
    const { windowId } = item;
    if (item.type === "damage") push(rows, windowId, item);
    else if (item.type === "member") push(members, windowId, item.actor);
    else {
      yield {
        window: item,
        rows: rows.get(windowId),
        members: members.get(windowId) ?? [],
      };
      rows.delete(windowId);
      members.delete(windowId);
    }
  }
}

export function* summarizeWindows(
  items: Iterable<WindowInput>,
): Generator<WindowResult, void, undefined> {
  for (const { window, rows, members } of closedWindows(items))
    yield windowResult(window, rows, members);
}
export * from "./series";
