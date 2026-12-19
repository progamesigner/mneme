import { memberNumbers } from "./members";
import {
  type DeathSource,
  groupFiles,
  type Report,
  type WindowReport,
} from "./report";
import { listFights } from "./trends";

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

const namesOf = (report: Report, players: ReadonlySet<number>) => {
  const names: Record<number, string> = {};
  for (const [player, name] of Object.entries(report.names))
    if (players.has(Number(player))) names[Number(player)] = name;
  return Object.freeze(names);
};

// The report a scope needs, with names only for players its windows show: a file's report can name players who
// are in no window (bystanders in town, kept by the player map shared across files). Windows keep their objects and
// player numbers, so every view of them gets the same data.
// A window also gets the member numbers of its fight in this report (fightNumbers), as labels show them with names
// off, and leaves out diagnostics: unreadable lines are not tied to windows and no view reads the count.
export function sliceReport(report: Report, scope: SliceScope): Report {
  if (scope.kind === "file") {
    const players = new Set(
      report.windows.flatMap((w) => [...windowPlayers(w)]),
    );
    return Object.freeze({ ...report, names: namesOf(report, players) });
  }
  const window = report.windows.find((w) => w.windowId === scope.windowId);
  if (window === undefined)
    throw new RangeError(`No window ${scope.windowId} in the report`);
  const fight = listFights(groupFiles([report])).find((f) =>
    f.pulls.some((p) => p.window.windowId === scope.windowId),
  );
  const numbers = memberNumbers(fight?.pulls.map((p) => p.window.rows) ?? []);
  const fightNumbers: Record<number, number> = {};
  for (const row of window.rows) {
    const n = numbers.get(row.player);
    if (n !== undefined) fightNumbers[row.player] = n;
  }
  return Object.freeze({
    windows: Object.freeze([window]),
    names: namesOf(report, windowPlayers(window)),
    fightNumbers: Object.freeze(fightNumbers),
  });
}
