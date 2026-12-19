import type { DeathSource, Report, WindowReport } from "./report";

// What part of a file's report to keep: one window (a pull) by its windowId, or the whole file.
export type SliceScope =
  Readonly<{ kind: "file" }> | Readonly<{ kind: "window"; windowId: number }>;

// Every player number a window shows: members, and players named in deaths, recaps, revives, heals and the series.
export function windowPlayers(window: WindowReport): ReadonlySet<number> {
  const found = new Set<number>();
  const source = (s: DeathSource) => {
    if (s.kind === "player") found.add(s.player);
  };
  for (const row of window.rows) {
    found.add(row.player);
    for (const heal of row.heals) if (heal.target) found.add(heal.target);
  }
  for (const death of window.deaths) {
    found.add(death.player);
    source(death.source);
    for (const e of death.recap) source(e.source);
  }
  for (const revive of window.revives) {
    found.add(revive.player);
    if (revive.raiser !== undefined) found.add(revive.raiser);
  }
  for (const p of window.series?.players ?? [])
    if (p.player) found.add(p.player);
  return found;
}

// The report a scope needs. A window keeps its object and player numbers unchanged, so every view of that pull gets
// the same data; names keep only that window's players. diagnostics stays the file's count: it is not per window.
// The whole file is the report itself.
export function sliceReport(report: Report, scope: SliceScope): Report {
  if (scope.kind === "file") return report;
  const window = report.windows.find((w) => w.windowId === scope.windowId);
  if (window === undefined)
    throw new RangeError(`No window ${scope.windowId} in the report`);
  const players = windowPlayers(window);
  const names: Record<number, string> = {};
  for (const [player, name] of Object.entries(report.names))
    if (players.has(Number(player))) names[Number(player)] = name;
  return Object.freeze({
    windows: Object.freeze([window]),
    diagnostics: report.diagnostics,
    names: Object.freeze(names),
  });
}
