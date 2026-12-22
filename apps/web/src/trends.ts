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
  // The main target's remaining HP share at the window's end; undefined when the log shows no HP for it.
  remaining: number | undefined;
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

// A fight's name is its zone; the main target is added only when another fight shares the zone.
export function fightName<W extends Pull>(
  fight: FightTrend<W>,
  fights: readonly FightTrend<W>[],
  unknownZone: string,
  colon: string,
): string {
  const zone = fight.zone?.name || unknownZone;
  const shared = fights.some(
    (f) => f !== fight && f.zone?.id === fight.zone?.id,
  );
  return shared && fight.target ? zone + colon + fight.target : zone;
}

// A fight is a zone and a main target; its pulls are summarized windows across files and visits.
// Every fight with at least one pull, in the order of its first pull; a pull without a zone or main target
// is its own fight (key from the window). Pulls are numbered from firstPull, which a shared pull sets to its number.
export function listFights<W extends Pull>(
  groups: readonly WindowGroup<W>[],
  firstPull = 1,
): readonly FightTrend<W>[] {
  const fights = new Map<string, W[]>();
  for (const window of groups.flatMap((g) => g.windows)) {
    if (window.status !== "summary") continue;
    const { zone, progress } = window;
    const id =
      zone && progress ? `${zone.id}\0${progress.name}` : `\0${window.key}`;
    const pulls = fights.get(id) ?? [];
    fights.set(id, pulls);
    pulls.push(window);
  }
  return [...fights.values()]
    .map((windows) => {
      windows.sort((a, b) => a.startMs - b.startMs);
      const pulls = windows.map((window, i) =>
        Object.freeze({
          window,
          number: firstPull + i,
          remaining: window.progress?.maxHp
            ? window.progress.hp / window.progress.maxHp
            : undefined,
        }),
      );
      return Object.freeze({
        zone: windows[0]?.zone,
        target: windows[0]?.progress?.name ?? "",
        pulls: Object.freeze(pulls),
        bestWipe: lowestWipe(pulls),
        firstClear: pulls.find((p) => p.window.outcome === "clear")?.number,
      });
    })
    .sort(
      (a, b) =>
        (a.pulls[0]?.window.startMs ?? 0) - (b.pulls[0]?.window.startMs ?? 0),
    );
}

// The least HP left among the wipes whose HP the log shows; undefined when there is none.
export function lowestWipe(
  pulls: readonly Readonly<{
    window: Pick<Pull, "outcome">;
    remaining: number | undefined;
  }>[],
): number | undefined {
  const left = pulls.flatMap((p) =>
    p.window.outcome === "wipe" && p.remaining !== undefined
      ? [p.remaining]
      : [],
  );
  return left.length ? Math.min(...left) : undefined;
}

// The fights with a zone, a main target and two or more pulls, keyed by each pull's window key.
export function fightTrends<W extends Pull>(
  groups: readonly WindowGroup<W>[],
): ReadonlyMap<string, FightTrend<W>> {
  const trends = new Map<string, FightTrend<W>>();
  for (const fight of listFights(groups)) {
    const first = fight.pulls[0]?.window;
    if (fight.pulls.length < 2 || !first?.zone || !first.progress) continue;
    for (const p of fight.pulls) trends.set(p.window.key, fight);
  }
  return trends;
}

// The fights as seen from one file: only that file's pulls (keeping their numbers), and only fights left with one.
export function onlyFile<
  F extends { pulls: readonly { window: { file: number } }[] },
>(fights: readonly F[], file: number | undefined): readonly F[] {
  if (file === undefined) return fights;
  return fights.flatMap((f) => {
    const pulls = f.pulls.filter((p) => p.window.file === file);
    return pulls.length ? [Object.freeze({ ...f, pulls })] : [];
  });
}
