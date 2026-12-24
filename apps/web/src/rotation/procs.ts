import { ownCasts } from "../own";
import type { OwnStatus, SkillRow } from "../report";
import { type Span, within } from "../spans";
import { PROC_ROWS } from "./proc-data";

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
  const rows = procs.map(({ statusId }) => ({
    statusId,
    gained: 0,
    used: 0,
    dropped: 0,
    overwritten: 0,
  }));
  const issues: ProcIssue[] = [];
  // Uses of each open proc. Insertion order is the order procs opened; a cast consumes the earliest one it can.
  const open = new Map<number, number>();
  const excused = [
    ...dead,
    ...deaths.map((d) => [d - DEATH_LEAD_MS, d] as const),
    ...downtime,
  ];
  const close = (n: number, p: Proc, at: number, type: ProcIssue["type"]) => {
    const lost = Math.max(0, p.stacks - (open.get(n) ?? p.stacks));
    open.delete(n);
    const reported =
      type === "overwritten"
        ? !p.mayOverwrite && p.reportsOverwrites
        : p.reportsDrops && at < durationMs && !within(excused, at);
    const row = rows[n];
    if (lost === 0 || !reported || !row) return;
    row[type] += lost;
    issues.push({ type, statusId: p.statusId, at, lost });
  };
  let gibbetUntil = -Infinity;
  const gain = (n: number, p: Proc, { at, count }: OwnStatus) => {
    if (p.statusId === ENHANCED_GIBBET) {
      if (gibbetUntil > at) return;
      gibbetUntil = at + GIBBET_IGNORE_MS;
    }
    // The log repeats the 26 line with a lower count as stacks are spent; those are not new procs.
    if (p.stacks > 1 && count < p.stacks) return;
    close(n, p, at, "overwritten");
    open.set(n, 0);
    const row = rows[n];
    if (row) row.gained += p.stacks;
  };
  const use = (id: number) => {
    for (const [n, uses] of open) {
      const row = rows[n];
      if (!row || !procs[n]?.actions.includes(id)) continue;
      open.set(n, uses + 1);
      row.used++;
      if (!MAY_CONSUME_MORE.has(id)) break;
    }
  };
  const steps = [
    ...ownCasts(skills)
      .filter((c) => !within(downtime, c.at))
      .map((c) => ({ at: c.at, order: 1, run: () => use(c.id) })),
    ...statuses.flatMap((s) => {
      const n = s.self ? procs.findIndex((p) => p.statusId === s.effectId) : -1;
      const p = procs[n];
      if (!p) return [];
      return s.kind === "add"
        ? [{ at: s.at, order: 0, run: () => gain(n, p, s) }]
        : [{ at: s.at, order: 2, run: () => close(n, p, s.at, "dropped") }];
    }),
  ].sort((a, b) => a.at - b.at || a.order - b.order);
  for (const { run } of steps) run();
  return {
    // Procs xivanalysis does not report still take part above (they decide which proc a cast consumes).
    rows: rows.filter(
      (r, n) =>
        r.gained > 0 && (procs[n]?.reportsDrops || procs[n]?.reportsOverwrites),
    ),
    issues: issues.sort((a, b) => a.at - b.at),
  };
}
