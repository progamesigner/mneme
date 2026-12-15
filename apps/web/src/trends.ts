import type { WindowGroup, WindowReport } from "./report";

type Pull = Pick<
  WindowReport,
  "zone" | "status" | "startMs" | "outcome" | "progress"
> &
  Readonly<{ key: string }>;

export type TrendPull<W> = Readonly<{
  window: W;
  // 1-based place among the fight's pulls.
  number: number;
  // The main target's remaining HP share at the window's end.
  remaining: number;
}>;

export type FightTrend<W> = Readonly<{
  zone: WindowReport["zone"];
  target: string;
  pulls: readonly TrendPull<W>[];
  // The lowest remaining HP share among wipes.
  bestWipe: number | undefined;
  // Number of the first cleared pull.
  firstClear: number | undefined;
}>;

// A fight is a zone and a main target; its pulls are summarized windows across files and visits.
// Keyed by window key, only for fights with two or more pulls.
export function fightTrends<W extends Pull>(
  groups: readonly WindowGroup<W>[],
): ReadonlyMap<string, FightTrend<W>> {
  const fights = new Map<string, W[]>();
  for (const window of groups.flatMap((g) => g.windows)) {
    const { zone, progress } = window;
    if (window.status !== "summary" || !zone || !progress) continue;
    const id = `${zone.id}\0${progress.name}`;
    const pulls = fights.get(id) ?? [];
    fights.set(id, pulls);
    pulls.push(window);
  }
  const trends = new Map<string, FightTrend<W>>();
  for (const windows of fights.values()) {
    if (windows.length < 2) continue;
    windows.sort((a, b) => a.startMs - b.startMs);
    const pulls = windows.map((window, i) =>
      Object.freeze({
        window,
        number: i + 1,
        remaining: window.progress
          ? window.progress.hp / window.progress.maxHp
          : 0,
      }),
    );
    const wipes = pulls.filter((p) => p.window.outcome === "wipe");
    const trend = Object.freeze({
      zone: windows[0]?.zone,
      target: windows[0]?.progress?.name ?? "",
      pulls: Object.freeze(pulls),
      bestWipe: wipes.length
        ? Math.min(...wipes.map((p) => p.remaining))
        : undefined,
      firstClear: pulls.find((p) => p.window.outcome === "clear")?.number,
    });
    for (const window of windows) trends.set(window.key, trend);
  }
  return trends;
}
