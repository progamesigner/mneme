import { expect, test } from "vitest";
import { playerGauges } from "./job-gauges";
import { jobResult } from "./jobs";
import { fightMemberNumbers, memberNumbers } from "./members";
import { personalAnalysis } from "./personal";
import {
  buildReport,
  type FileWindow,
  groupFiles,
  type Report,
} from "./report";
import { sliceReport, windowPlayers } from "./report-slice";
import { mitigationNames } from "./statuses";
import { syntheticLog, syntheticTownLog } from "./synthetic-log";
import { gcdUptime, missedBursts, pullDps, teamFindings } from "./team";
import {
  binSeries,
  cursorInfo,
  hpSteps,
  killingBlow,
  mergeCasts,
  rangeStats,
  statusesAt,
  timelineGaps,
  windowEvents,
  windowPhases,
} from "./timeline";
import { fightTrends, listFights } from "./trends";

const full = buildReport([new TextEncoder().encode(syntheticLog())]);
const pulls = full.windows.filter((w) => w.status === "summary");

// The pull as the page holds it, from a list of file reports (one file here).
const shown = (report: Report, windowId: number) =>
  groupFiles([report])
    .flatMap((g) => g.windows)
    .find((w) => w.windowId === windowId) as FileWindow;

// Labels with names off, as App.vue gives them: the member number in the fight, else the player number.
function numberLabels(window: FileWindow, report: Report) {
  const fight = listFights(groupFiles([report])).find((f) =>
    f.pulls.some((p) => p.window.windowId === window.windowId),
  );
  const numbers = fightMemberNumbers(
    fight?.pulls.map((p) => p.window.rows) ?? [],
    report.fightNumbers,
  );
  return [...windowPlayers(window)].map((p) => numbers.get(p) ?? p);
}

// What the pull page and its personal views derive from one window, with labels by character name and by number.
function views(window: FileWindow, report: Report) {
  const label = (player: number) => report.names[player] ?? `#${player}`;
  const names = mitigationNames(window.rows);
  const checks = window.rows.map((row) => {
    const a = personalAnalysis(window, row.player);
    return {
      player: row.player,
      uptime: gcdUptime(a?.idle),
      idleMs: a?.idle?.idleMs ?? 0,
      missed: missedBursts(a?.burst),
    };
  });
  const duration = window.durationMs ?? 0;
  const steps = [0, 7000, 19000, 25000, 45000, duration];
  return {
    // index, the window's place in its file, is shown nowhere; in a slice it is always 1.
    window: { ...window, index: undefined },
    labels: [...windowPlayers(window)].map(label),
    numbers: numberLabels(window, report),
    overview: {
      findings: teamFindings(window, checks),
      sources: window.deaths.map((d) => [
        label(d.player),
        d.source.kind === "player" ? label(d.source.player) : d.source,
      ]),
    },
    timeline: {
      phases: windowPhases(window),
      events: windowEvents(window),
      casts: mergeCasts(window.enemyCasts),
      gaps: [undefined, ...window.rows.map((r) => r.player)].map((p) =>
        timelineGaps(window, p),
      ),
      bars:
        window.series &&
        binSeries(window.series.total, window.series.bucketMs, duration, 40),
      cursor: ["team" as const, ...window.rows.map((r) => r.player)].map(
        (who) => steps.map((ms) => cursorInfo(window, who, ms)),
      ),
    },
    ranges: steps.flatMap((from) =>
      steps
        .filter((to) => to > from)
        .map(
          (to) =>
            window.series && rangeStats(window.series, duration, from, to),
        ),
    ),
    deaths: window.deaths.map((d) => ({
      blow: killingBlow(d),
      hp: hpSteps(d.recap, 10000),
      recap: d.recap.map((e) =>
        e.source.kind === "player" ? label(e.source.player) : e.source,
      ),
      statuses: window.rows
        .filter((r) => r.player === d.player)
        .map((r) => statusesAt(r, d.offsetMs, names)),
    })),
    revives: window.revives.map((r) => [
      label(r.player),
      r.raiser === undefined ? undefined : label(r.raiser),
    ]),
    personal: window.rows.map((row) => ({
      analysis: personalAnalysis(window, row.player),
      jobs: jobResult(window, row),
      gauges: playerGauges(window, row.player),
      heals: row.heals.map((h) => label(h.target)),
    })),
  };
}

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
  // Job checks run at level 100 and are skipped when synced.
  const [first, , synced] = pulls as [FileWindow, FileWindow, FileWindow];
  expect(first.rows.some((r) => jobResult(first, r) !== undefined)).toBe(true);
  expect(synced.rows.every((r) => jobResult(synced, r) === undefined)).toBe(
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
  expect(pullDps(sliceFights[0], player)).toEqual([first.rows[0]?.dps]);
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
