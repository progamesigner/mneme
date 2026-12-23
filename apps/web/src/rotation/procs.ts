import type { OwnStatus, SkillRow } from "../report";
import { PROC_ROWS } from "./proc-data";

type Span = readonly [number, number];

type Proc = Readonly<{
  statusId: number;
  stacks: number;
  mayOverwrite: boolean;
  reportsDrops: boolean;
  reportsOverwrites: boolean;
  actions: readonly number[];
}>;

// Wide Volley is Shadowbite below level 72; the source lists only actions of level 100.
const HAWKS_EYE = 3861;
const WIDE_VOLLEY = 36974;
const rows = PROC_ROWS.trim()
  .split("\n")
  .map((line) => line.split(" "));
export const PROCS: ReadonlyMap<string, readonly Proc[]> = rows.reduce(
  (map, [job = "", status, stacks, flags = "", actions = ""]) =>
    map.set(job, [
      ...(map.get(job) ?? []),
      {
        statusId: Number(status),
        stacks: Number(stacks),
        mayOverwrite: flags[0] === "1",
        reportsDrops: flags[1] === "1",
        reportsOverwrites: flags[2] === "1",
        actions: [
          ...actions.split(",").map(Number),
          ...(Number(status) === HAWKS_EYE ? [WIDE_VOLLEY] : []),
        ],
      },
    ]),
  new Map<string, Proc[]>(),
);
// Actions that may go on to consume another open proc after the first (PCT Hyperphantasia spells).
const MAY_CONSUME_MORE: ReadonlySet<number> = new Set(
  rows.flatMap(([, , , , , more = "-"]) =>
    more === "-" ? [] : more.split(",").map(Number),
  ),
);

// Procs lost per window after xivanalysis core Procs: dropped (removed with fewer uses than stacks) and
// overwritten (applied again while active, unless the proc may be overwritten).
export type ProcIssue = Readonly<{
  type: "dropped" | "overwritten";
  statusId: number;
  // When the proc ended, from the window start.
  at: number;
  // Stacks lost.
  lost: number;
}>;
export type ProcRow = Readonly<{
  statusId: number;
  // Stacks gained (procs times stacksApplied) and used.
  gained: number;
  used: number;
  dropped: number;
  overwritten: number;
}>;
export type ProcCheck = Readonly<{
  rows: readonly ProcRow[];
  issues: readonly ProcIssue[];
}>;

// A proc removed this long before the player's 25 line was removed by the death (observed: 2.0-2.25 s).
export const DEATH_LEAD_MS = 2500;
// RPR: Enhanced Gibbet applies again within this long are ignored (xivanalysis rpr Procs).
const GIBBET_IGNORE_MS = 2300;
const ENHANCED_GIBBET = 2588;

const inSpans = (at: number, spans: readonly Span[]) =>
  spans.some(([a, b]) => a <= at && at <= b);

type Open = { uses: number };

// deaths: the player's 25 offsets; dead: spans from a death to its revive (deadSpans).
// Same-ms order: proc applies, then casts, then removals (status lines trail the cast by about 600 ms).
export function procCheck(
  job: string,
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  deaths: readonly number[],
  dead: readonly Span[],
  downtime: readonly Span[],
  durationMs: number,
): ProcCheck | undefined {
  const procs = PROCS.get(job);
  if (procs === undefined) return undefined;
  const byStatus = new Map(procs.map((p) => [p.statusId, p]));
  type Step =
    | { at: number; order: number; kind: "cast"; actionId: number }
    | { at: number; order: number; kind: "add" | "remove"; s: OwnStatus };
  const steps: Step[] = [];
  for (const s of skills)
    if (!s.pet)
      for (const at of s.times)
        steps.push({ at, order: 1, kind: "cast", actionId: s.actionId });
  for (const s of statuses)
    if (s.self && byStatus.has(s.effectId))
      steps.push({
        at: s.at,
        order: s.kind === "add" ? 0 : 2,
        kind: s.kind,
        s,
      });
  steps.sort((a, b) => a.at - b.at || a.order - b.order);

  const deadAt = (at: number) =>
    inSpans(at, dead) || deaths.some((d) => d - DEATH_LEAD_MS <= at && at <= d);
  // Insertion order is the order procs opened; a cast consumes the earliest open proc it can.
  const open = new Map<number, Open>();
  const totals = new Map(
    procs.map((p) => [
      p.statusId,
      { gained: 0, used: 0, dropped: 0, overwritten: 0 },
    ]),
  );
  const issues: ProcIssue[] = [];
  let gibbetUntil = Number.NEGATIVE_INFINITY;
  const close = (p: Proc, at: number, overwritten: boolean) => {
    const w = open.get(p.statusId);
    if (w === undefined) return;
    open.delete(p.statusId);
    const lost = Math.max(0, p.stacks - w.uses);
    const total = totals.get(p.statusId);
    if (lost === 0 || total === undefined) return;
    if (overwritten) {
      if (p.mayOverwrite || !p.reportsOverwrites) return;
      total.overwritten += lost;
      issues.push({ type: "overwritten", statusId: p.statusId, at, lost });
    } else {
      if (!p.reportsDrops || at >= durationMs) return;
      if (deadAt(at) || inSpans(at, downtime)) return;
      total.dropped += lost;
      issues.push({ type: "dropped", statusId: p.statusId, at, lost });
    }
  };
  for (const step of steps) {
    if (step.kind === "cast") {
      if (inSpans(step.at, downtime)) continue;
      for (const [statusId, w] of open) {
        if (!byStatus.get(statusId)?.actions.includes(step.actionId)) continue;
        w.uses++;
        const total = totals.get(statusId);
        if (total) total.used++;
        if (!MAY_CONSUME_MORE.has(step.actionId)) break;
      }
      continue;
    }
    const p = byStatus.get(step.s.effectId);
    if (p === undefined) continue;
    if (step.kind === "remove") {
      close(p, step.at, false);
      continue;
    }
    if (p.statusId === ENHANCED_GIBBET) {
      if (gibbetUntil > step.at) continue;
      gibbetUntil = step.at + GIBBET_IGNORE_MS;
    }
    // The log repeats the 26 line with a lower count as stacks are spent; those are not new procs.
    if (p.stacks > 1 && step.s.count < p.stacks) continue;
    const w = open.get(p.statusId);
    if (w) close(p, step.at, true);
    open.set(p.statusId, { uses: 0 });
    const total = totals.get(p.statusId);
    if (total) total.gained += p.stacks;
  }
  return {
    rows: procs.flatMap((p) => {
      const t = totals.get(p.statusId);
      // Procs xivanalysis does not report still take part above (they decide which proc a cast consumes).
      const reported = p.reportsDrops || p.reportsOverwrites;
      return t && reported && t.gained > 0
        ? [{ statusId: p.statusId, ...t }]
        : [];
    }),
    issues: issues.sort((a, b) => a.at - b.at),
  };
}
