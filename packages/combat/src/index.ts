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

export function summarize(
  events: readonly Damage[],
  startMs: number,
  endMs: number,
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
    if (event.timeMs < startMs || event.timeMs >= endMs) continue;
    totals.set(event.actor, (totals.get(event.actor) ?? 0) + event.amount);
    damage += event.amount;
    if (!Number.isSafeInteger(damage)) return err("invalid-event");
  }
  const seconds = (endMs - startMs) / 1000;
  const rows = Array.from(totals, ([actor, value]) =>
    Object.freeze({ actor, damage: value, dps: value / seconds }),
  ).sort((a, b) => b.damage - a.damage);
  return ok(
    Object.freeze({ damage, dps: damage / seconds, rows: Object.freeze(rows) }),
  );
}
