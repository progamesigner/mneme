import { type Row, summarizeWindows, type WindowResult } from "@review/combat";
import type { AttributedItem } from "./attribution";
import { type CombatInputItem, combatInput } from "./combat-input";
import type { AddCombatant } from "./events";

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

export type JobTable = {
  readonly size: number;
  // Records a player's job; ids that are not players (10 prefix) or have job 0 are ignored.
  observe(event: AddCombatant): void;
  get(id: string): number | undefined;
};

// Latest job per player id. It holds at most one entry per player id seen in a 03 line.
export function createJobTable(): JobTable {
  const jobs = new Map<string, number>();
  return {
    get size() {
      return jobs.size;
    },
    observe(event) {
      const id = normalize(event.id);
      if (id.startsWith("10") && event.jobId !== 0) jobs.set(id, event.jobId);
    },
    get: (id) => jobs.get(normalize(id)),
  };
}

export type JobRow = Row & Readonly<{ job: number | "unknown" }>;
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
export type JobSummaryItem =
  | Readonly<{ type: "result"; result: JobWindowResult }>
  | Extract<CombatInputItem, { type: "diagnostic" }>;

// summarizeWindows plus a job on every row. A window's result is yielded the moment its closing item is
// read, so the table holds the 03 lines up to the window's end line; later ones do not apply.
// A player without a usable 03 line gets "unknown", never 0.
export function* summarizeWithJobs(
  items: Iterable<AttributedItem>,
): Generator<JobSummaryItem, void, undefined> {
  const table = createJobTable();
  const diagnostics: JobSummaryItem[] = [];
  function* feed() {
    for (const item of combatInput(observed())) {
      if (item.type === "diagnostic") diagnostics.push(item);
      else yield item;
    }
  }
  function* observed() {
    for (const item of items) {
      if (item.type === "combatant") table.observe(item.event);
      yield item;
    }
  }
  const label = (result: WindowResult): JobWindowResult => {
    const { skills } = result;
    if (skills.status !== "summary") return result as JobWindowResult;
    const rows = skills.summary.rows.map((row) =>
      Object.freeze({
        ...row,
        job: table.get(row.actor.toString(16)) ?? ("unknown" as const),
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
    yield* diagnostics.splice(0);
    yield Object.freeze({ type: "result" as const, result: label(result) });
  }
  yield* diagnostics.splice(0);
}
