// What the timeline shows for an event or a skill use: some lead-in, the whole stretch for downtime.
export type SpanEvent = Readonly<{
  kind: "raidwide" | "death" | "revive" | "phase" | "downtime" | "use";
  offsetMs: number;
  toMs?: number;
}>;

const BEFORE_MS = {
  raidwide: 5000,
  death: 10000,
  revive: 5000,
  phase: 5000,
  downtime: 5000,
  use: 5000,
};
// A raidwide shows what followed the hit too; deaths, revives and phases only a moment after.
const AFTER_MS = {
  raidwide: 5000,
  death: 2000,
  revive: 2000,
  phase: 2000,
  downtime: 0,
  // A defensive's use: long enough after to see what it covered.
  use: 10000,
};

export function eventSpan(
  e: SpanEvent,
  durationMs: number,
): Readonly<{ fromMs: number; toMs: number }> {
  const end = (e.kind === "downtime" ? e.toMs : undefined) ?? e.offsetMs;
  const toMs = Math.min(durationMs, end + AFTER_MS[e.kind]);
  return {
    fromMs: Math.min(toMs, Math.max(0, e.offsetMs - BEFORE_MS[e.kind])),
    toMs,
  };
}
