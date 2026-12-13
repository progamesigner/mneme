import {
  attributeActionEffects,
  decodeActEvents,
  summarizeWithJobs,
  summaryKinds,
} from "@review/source-act";

export type ReportRow = Readonly<{
  player: number;
  abbreviation: string;
  damage: number;
  dps: number;
  share: number;
}>;
export type WindowReport = Readonly<{
  windowId: number;
  startMs: number;
  durationMs: number | undefined;
  status: "summary" | "no-skill-data" | "invalid";
  damage: number;
  dps: number;
  rows: readonly ReportRow[];
}>;
export type Report = Readonly<{
  windows: readonly WindowReport[];
  diagnostics: number;
}>;

// Players are numbered by first appearance in a summary row, so the report shows no ids or names.
export function buildReport(chunks: Iterable<Uint8Array>): Report {
  const players = new Map<number, number>();
  const windows: WindowReport[] = [];
  let diagnostics = 0;
  const items = attributeActionEffects(decodeActEvents(chunks, summaryKinds));
  for (const item of summarizeWithJobs(items)) {
    if (item.type === "diagnostic") {
      diagnostics++;
      continue;
    }
    const { windowId, startMs, endMs, skills } = item.result;
    const summary = skills.status === "summary" ? skills.summary : undefined;
    const rows = (summary?.rows ?? []).map((row) => {
      if (!players.has(row.actor)) players.set(row.actor, players.size + 1);
      return Object.freeze({
        player: players.get(row.actor) ?? 0,
        abbreviation: row.abbreviation,
        damage: row.damage,
        dps: row.dps,
        share: row.damage / (summary?.damage || 1),
      });
    });
    windows.push(
      Object.freeze({
        windowId,
        startMs,
        durationMs: endMs === undefined ? undefined : endMs - startMs,
        status: skills.status,
        damage: summary?.damage ?? 0,
        dps: summary?.dps ?? 0,
        rows: Object.freeze(rows),
      }),
    );
  }
  return Object.freeze({ windows: Object.freeze(windows), diagnostics });
}
