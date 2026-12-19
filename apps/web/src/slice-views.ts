// Test helper: what the page derives from one pull, to compare a report with a copy or slice of it.
import { playerGauges } from "./job-gauges";
import { jobResult } from "./jobs";
import { fightMemberNumbers } from "./members";
import { personalAnalysis } from "./personal";
import {
  type DeathSource,
  type FileWindow,
  groupFiles,
  type Report,
} from "./report";
import { type SliceScope, sliceReport, windowPlayers } from "./report-slice";
import { mitigationNames } from "./statuses";
import { gcdUptime, missedBursts, teamFindings } from "./team";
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
import { listFights } from "./trends";

// The pull as the page holds it, from a list of file reports (one file here).
export const shown = (report: Report, windowId: number) =>
  groupFiles([report])
    .flatMap((g) => g.windows)
    .find((w) => w.windowId === windowId) as FileWindow;

// Labels with names off, as App.vue gives them: the member number in the fight, else the player number.
export function numberLabels(window: FileWindow, report: Report) {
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
export function views(window: FileWindow, report: Report) {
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

// Strings swapped for their stand-ins, anywhere in a value.
export function swap(
  value: unknown,
  ids: ReadonlyMap<string, string>,
): unknown {
  if (typeof value === "string") return ids.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => swap(v, ids));
  if (value instanceof Map)
    return new Map([...value].map(([k, v]) => [swap(k, ids), swap(v, ids)]));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, swap(v, ids)]),
    );
  return value;
}

// 00:00 UTC of the day this machine's clock shows at a time.
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

// The views of every pull a share of report holds, as the local page shows that scope: names as the share keeps
// them (none without names, with typed companion names left out), and player ids as the share's stand-ins. Without
// names, starts move to 00:00 UTC of the first pull's day, the only change a share makes to what the page shows.
export function localViews(
  report: Report,
  scope: SliceScope,
  names: boolean,
  shared: Report,
) {
  const slice = sliceReport(report, scope);
  const ids = new Map<string, string>();
  for (const [i, w] of slice.windows.entries())
    for (const [j, r] of w.rows.entries())
      for (const [k, s] of r.statusEvents.entries()) {
        const to = shared.windows[i]?.rows[j]?.statusEvents[k]?.targetId;
        if (to !== undefined) ids.set(s.targetId, to);
      }
  const first = Math.min(...slice.windows.map((w) => w.startMs));
  const local: Report = names
    ? slice
    : {
        ...slice,
        names: {},
        windows: slice.windows.map((w) => ({
          ...w,
          startMs: w.startMs - first + dayOf(first),
          deaths: w.deaths.map((d) => ({
            ...d,
            source: unnamed(d.source),
            recap: d.recap.map((e) => ({ ...e, source: unnamed(e.source) })),
          })),
          enemyCasts: w.enemyCasts.map((c) =>
            c.owner?.custom ? { ...c, source: "" } : c,
          ),
        })),
      };
  return swap(
    local.windows
      .filter((w) => w.status === "summary")
      .map((w) => views(shown(local, w.windowId), local)),
    ids,
  );
}

const unnamed = (source: DeathSource): DeathSource =>
  source.kind === "enemy" && source.owner?.custom
    ? { ...source, name: "" }
    : source;

// The views of every pull in a report the page shows, as a viewer of a share sees them.
export const reportViews = (report: Report) =>
  report.windows
    .filter((w) => w.status === "summary")
    .map((w) => views(shown(report, w.windowId), report));
