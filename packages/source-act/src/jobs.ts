import { type Row, summarizeWindows, type WindowResult } from "@review/combat";
import type { AttributedItem } from "./attribution";
import {
  type CombatInputItem,
  combatInput,
  partyTracker,
} from "./combat-input";
import type { AddCombatant } from "./events";
import { jobAbbreviation } from "./job-abbreviations";

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

export type JobTable = {
  readonly size: number;
  // Records a player's job; ids that are not players (10 prefix) or have job 0 are ignored.
  observe(event: AddCombatant): void;
  get(id: string): number | undefined;
  // The level from the same 03 line as the job; undefined when that line had none.
  level(id: string): number | undefined;
};

// Latest job per player id. It holds at most one entry per player id seen in a 03 line.
export function createJobTable(): JobTable {
  const jobs = new Map<string, number>();
  const levels = new Map<string, number | undefined>();
  return {
    get size() {
      return jobs.size;
    },
    observe(event) {
      const id = normalize(event.id);
      if (!id.startsWith("10") || event.jobId === 0) return;
      jobs.set(id, event.jobId);
      levels.set(id, event.level);
    },
    get: (id) => jobs.get(normalize(id)),
    level: (id) => levels.get(normalize(id)),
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

// summarizeWindows plus a job on every row. A window's result is yielded the moment its closing item is
// read, so the table holds the 03 lines up to the window's end line; later ones do not apply.
// A player without a usable 03 line gets "unknown", never 0.
export function* summarizeWithJobs(
  items: Iterable<AttributedItem>,
): Generator<JobSummaryItem, void, undefined> {
  yield* summarizeJobInputs(jobInputs(items));
}

// Stat-layer input plus the 03 lines, in input order.
export type JobInput =
  | CombatInputItem
  | Readonly<{ type: "combatant"; event: AddCombatant }>;

function* jobInputs(items: Iterable<AttributedItem>): Generator<JobInput> {
  const party = partyTracker();
  for (const item of items) {
    if (item.type === "combatant") yield item;
    else yield* combatInput([item], party);
  }
}

// The part of summarizeWithJobs after combatInput; summarizeLog feeds it directly.
export function* summarizeJobInputs(
  inputs: Iterable<JobInput>,
): Generator<JobSummaryItem, void, undefined> {
  const table = createJobTable();
  const diagnostics: JobSummaryItem[] = [];
  function* feed() {
    for (const item of inputs) {
      if (item.type === "combatant") table.observe(item.event);
      else if (item.type === "diagnostic") diagnostics.push(item);
      else yield item;
    }
  }
  const label = (result: WindowResult): JobWindowResult => {
    const { skills } = result;
    if (skills.status !== "summary") return result as JobWindowResult;
    const unmapped = new Set<number>();
    const rows = skills.summary.rows.map((row) => {
      const job = table.get(row.actor.toString(16)) ?? ("unknown" as const);
      const abbreviation = job === "unknown" ? undefined : jobAbbreviation(job);
      if (job !== "unknown" && abbreviation === undefined) unmapped.add(job);
      return Object.freeze({
        ...row,
        job,
        abbreviation: abbreviation ?? ("unknown" as const),
        level: table.level(row.actor.toString(16)),
      });
    });
    for (const jobId of unmapped)
      diagnostics.push(
        Object.freeze({
          type: "diagnostic" as const,
          code: "unknown-job-code" as const,
          windowId: result.windowId,
          jobId,
        }),
      );
    return Object.freeze({
      ...result,
      skills: Object.freeze({
        status: "summary" as const,
        summary: Object.freeze({
          ...skills.summary,
          rows: Object.freeze(rows),
        }),
      }),
    });
  };
  for (const result of summarizeWindows(feed())) {
    const labeled = label(result);
    yield* diagnostics.splice(0);
    yield Object.freeze({ type: "result" as const, result: labeled });
  }
  yield* diagnostics.splice(0);
}
