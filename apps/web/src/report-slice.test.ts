import { expect, test } from "vitest";
import { jobResult } from "./jobs";
import { memberNumbers } from "./members";
import { personalAnalysis } from "./personal";
import { buildReport, type FileWindow, groupFiles } from "./report";
import { sliceReport } from "./report-slice";
import { numberLabels, shown, views } from "./slice-views";
import { syntheticLog, syntheticTownLog } from "./synthetic-log";
import { fightTrends, listFights } from "./trends";

const full = buildReport([new TextEncoder().encode(syntheticLog())]);
const pulls = full.windows.filter((w) => w.status === "summary");

// The town log read after the synthetic log, with the same player map: it names everyone, but only two fight.
const players = new Map<number, number>();
const first = buildReport([new TextEncoder().encode(syntheticLog())], players);
const town = buildReport(
  [new TextEncoder().encode(syntheticTownLog())],
  players,
);

test("the file scope keeps every window and the names of players in them", () => {
  for (const report of [full, first, town]) {
    const slice = sliceReport(report, { kind: "file" });
    const copy = structuredClone(slice);
    expect(copy.windows).toEqual(report.windows);
    expect(copy.diagnostics).toBe(report.diagnostics);
    for (const w of report.windows.filter((w) => w.status === "summary"))
      expect(views(shown(copy, w.windowId), copy)).toEqual(
        views(shown(report, w.windowId), report),
      );
  }
  expect(sliceReport(full, { kind: "file" }).names).toEqual(full.names);
  expect(Object.values(town.names)).toHaveLength(10);
  expect(
    Object.values(sliceReport(town, { kind: "file" }).names).sort(),
  ).toEqual(["Aster Pld", "Brin War"]);
});

test("the synthetic log reaches every part a pull view reads", () => {
  expect(pulls).toHaveLength(3);
  expect(pulls.map((w) => w.outcome)).toEqual(["wipe", "clear", "clear"]);
  expect(pulls.map((w) => w.rows.map((r) => r.level))).toEqual([
    Array(8).fill(100),
    Array(8).fill(100),
    Array(8).fill(90),
  ]);
  for (const w of pulls) {
    expect(w.rows.some((r) => r.skills.some((s) => s.pet))).toBe(true);
    expect(w.rows.some((r) => r.heals.length > 0)).toBe(true);
    expect(w.rows.some((r) => r.cancels.length > 0)).toBe(true);
    expect(w.rows.some((r) => r.given > 0)).toBe(true);
    expect(w.deaths.some((d) => d.recap.length > 0)).toBe(true);
    expect(w.revives.some((r) => r.raiser !== undefined)).toBe(true);
    expect(w.raidwides.length).toBeGreaterThan(0);
    expect(w.enemyCasts.length).toBeGreaterThan(0);
    expect(w.downtime.length).toBeGreaterThan(0);
    expect(w.enemyDeaths.length).toBeGreaterThan(0);
    expect(w.buffBands.length).toBeGreaterThan(0);
    expect(w.progress?.curve).toBeDefined();
  }
  // A synced pull keeps the job checks that hold at its level, and no buff windows.
  const [first, , synced] = pulls as [FileWindow, FileWindow, FileWindow];
  expect(first.rows.some((r) => jobResult(first, r) !== undefined)).toBe(true);
  expect(synced.rows.some((r) => jobResult(synced, r) !== undefined)).toBe(
    true,
  );
  expect(
    synced.rows.map((r) => personalAnalysis(synced, r.player)?.jobWindows),
  ).toContain("synced");
  // A player outside the party shows only in the first pull's recap.
  const outside = Object.entries(full.names).find(([, n]) => n === "Jo Ast");
  expect(
    first.deaths.some((d) =>
      d.recap.some(
        (e) =>
          e.source.kind === "player" &&
          e.source.player === Number(outside?.[0]),
      ),
    ),
  ).toBe(true);
});

test("a pull slice gives every view of that pull the same data as the full report", () => {
  for (const pull of pulls) {
    const slice = sliceReport(full, {
      kind: "window",
      windowId: pull.windowId,
    });
    // A saved slice is a copy: the page derives everything again from it.
    const copy = structuredClone(slice);
    expect(copy.windows).toHaveLength(1);
    expect("diagnostics" in copy).toBe(false);
    expect(views(shown(copy, pull.windowId), copy)).toEqual(
      views(shown(full, pull.windowId), full),
    );
  }
});

test("a pull slice keeps names only for players that pull shows", () => {
  const [first, second, synced] = pulls as [FileWindow, FileWindow, FileWindow];
  const names = (w: FileWindow) =>
    Object.values(
      sliceReport(full, { kind: "window", windowId: w.windowId }).names,
    ).sort();
  const party = [
    "Aster Pld",
    "Brin War",
    "Cael Whm",
    "Dara Sch",
    "Eli Mnk",
    "Gwen Smn",
    "Hal Blm",
  ];
  expect(names(first)).toEqual([...party, "Fen Brd", "Jo Ast"].sort());
  expect(names(second)).toEqual([...party, "Ivo Drg"].sort());
  expect(names(synced)).toEqual([...party, "Fen Brd"].sort());
  expect(Object.keys(full.names)).toHaveLength(10);
});

test("a slice of a window not in the report is refused", () => {
  expect(() => sliceReport(full, { kind: "window", windowId: -1 })).toThrow(
    RangeError,
  );
});

test("a pull slice has no other pulls to compare with, so it shows no trend", () => {
  const [first] = pulls as [FileWindow];
  const slice = sliceReport(full, { kind: "window", windowId: first.windowId });
  const fullFights = listFights(groupFiles([full]));
  const sliceFights = listFights(groupFiles([slice]));
  expect(fullFights[0]?.pulls).toHaveLength(2);
  expect(sliceFights).toHaveLength(1);
  expect(sliceFights[0]?.pulls.map((p) => p.number)).toEqual([1]);
  expect(fightTrends(groupFiles([slice])).size).toBe(0);
  const player = first.rows[0]?.player ?? 0;
  expect(
    sliceFights[0]?.pulls.map(
      (p) => p.window.rows.find((r) => r.player === player)?.dps,
    ),
  ).toEqual([first.rows[0]?.dps]);
});

// With names off, a member's number comes from the order of the fight's members over all its pulls. The first
// pull's party differs from the second's (a bard, then a dragoon), so the slice carries the fight's numbers.
test("with names off, a pull slice labels members as the full report does", () => {
  const [one] = pulls as [FileWindow];
  const slice = sliceReport(full, { kind: "window", windowId: one.windowId });
  const monk = one.rows.find((r) => r.abbreviation === "MNK")?.player ?? 0;
  expect(slice.fightNumbers?.[monk]).toBe(8);
  expect(memberNumbers([one.rows]).get(monk)).toBe(7);
  for (const pull of pulls) {
    const copy = structuredClone(
      sliceReport(full, { kind: "window", windowId: pull.windowId }),
    );
    expect(numberLabels(shown(copy, pull.windowId), copy)).toEqual(
      numberLabels(shown(full, pull.windowId), full),
    );
  }
});
