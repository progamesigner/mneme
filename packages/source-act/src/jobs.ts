import { type Row, summarizeWindows, type WindowResult } from "@review/combat";
import { hex8, isPlayerId, normalizeId } from "./actors";
import type { AttributedItem } from "./attribution";
import {
  type CombatInputItem,
  combatInput,
  partyTracker,
} from "./combat-input";
import type { AddCombatant } from "./events";
import { deepFreeze } from "./freeze";
import { jobAbbreviation } from "./job-abbreviations";

// Latest job per player id, with the level from the same 03 line. It holds at most one entry per player id seen in a
// 03 line.
export function createJobTable() {
  const jobs = new Map<string, AddCombatant>();
  return {
    get size() {
      return jobs.size;
    },
    // Ids that are not players or have job 0 are ignored.
    observe(event: AddCombatant) {
      if (isPlayerId(event.id) && event.jobId !== 0)
        jobs.set(normalizeId(event.id), event);
    },
    get: (id: string) => jobs.get(normalizeId(id))?.jobId,
    // undefined when the line had none.
    level: (id: string) => jobs.get(normalizeId(id))?.level,
  };
}

// abbreviation is the cactbot abbreviation of job, or "unknown" when there is no 03 or no mapping.
// level is from the same 03 line as job (the synced level in level-synced duties); undefined without one.
export type JobRow = Row &
  Readonly<{
    job: number | "unknown";
    abbreviation: string;
    level: number | undefined;
  }>;
export type JobSummary = Readonly<{
  damage: number;
  dps: number;
  rows: readonly JobRow[];
}>;
export type JobWindowResult = Readonly<
  Omit<WindowResult, "skills"> & {
    skills:
      | Exclude<WindowResult["skills"], { status: "summary" }>
      | Readonly<{ status: "summary"; summary: JobSummary }>;
  }
>;
export type JobDiagnostic = Readonly<{
  type: "diagnostic";
  code: "unknown-job-code";
  windowId: number;
  jobId: number;
}>;
export type JobSummaryItem =
  | Readonly<{ type: "result"; result: JobWindowResult }>
  | Extract<CombatInputItem, { type: "diagnostic" }>
  | JobDiagnostic;

// The record kinds summarizeWithJobs reads (zone, combatant, party, ability, AoE ability, combat state);
// pass them to decodeActEvents to skip every other line.
export const summaryKinds: ReadonlySet<string> = new Set([
  "01",
  "03",
  "11",
  "21",
  "22",
  "260",
]);

// A window's result with the jobs known when it closes, so later 03 lines do not apply; a code without an abbreviation is
// diagnosed first. A player without a usable 03 line gets "unknown", never 0.
export function withJobs(
  result: WindowResult,
  table: ReturnType<typeof createJobTable>,
): JobSummaryItem[] {
  const { skills, windowId } = result;
  if (skills.status !== "summary")
    return [deepFreeze({ type: "result", result: { ...result, skills } })];
  const unmapped = new Set<number>();
  const rows = skills.summary.rows.map((row): JobRow => {
    const id = hex8(row.actor);
    const job = table.get(id) ?? "unknown";
    const abbreviation = job === "unknown" ? job : jobAbbreviation(job);
    if (abbreviation === undefined) unmapped.add(job as number);
    return {
      ...row,
      job,
      abbreviation: abbreviation ?? "unknown",
      level: table.level(id),
    };
  });
  const summary = { ...skills.summary, rows };
  const labeled = {
    type: "result",
    result: { ...result, skills: { status: "summary", summary } },
  } as const;
  const diagnostics = [...unmapped].map(
    (jobId) =>
      ({
        type: "diagnostic",
        code: "unknown-job-code",
        windowId,
        jobId,
      }) as const,
  );
  return [...diagnostics, labeled].map(deepFreeze);
}

// summarizeWindows plus a job on every row; a window's result comes when its closing item is read.
export function* summarizeWithJobs(
  items: Iterable<AttributedItem>,
): Generator<JobSummaryItem, void, undefined> {
  const table = createJobTable();
  const party = partyTracker();
  const diagnostics: JobSummaryItem[] = [];
  function* feed() {
    for (const item of items) {
      if (item.type === "combatant") table.observe(item.event);
      else
        for (const input of combatInput([item], party))
          if (input.type === "diagnostic") diagnostics.push(input);
          else yield input;
    }
  }
  for (const result of summarizeWindows(feed())) {
    const labeled = withJobs(result, table);
    yield* diagnostics.splice(0);
    yield* labeled;
  }
  yield* diagnostics.splice(0);
}
