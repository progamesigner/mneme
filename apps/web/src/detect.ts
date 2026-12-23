import type { LogHeader } from "@review/source-act";
import { RELEASES } from "./patch";

// A region (REGIONS in entry.ts) and one of its versions, as the game picker names them.
export type Game = Readonly<{ region: string; version: string }>;

// Home world ids by region, first to last: XIVAPI's World sheet and the Chinese and Traditional Chinese game data,
// December 2026. Test servers and the broken ids some logs hold are outside them.
const WORLDS: readonly (readonly [from: number, to: number, region: string])[] =
  [
    [21, 99, "Global"],
    [400, 419, "Global"],
    [1042, 1201, "Chinese"],
    [2075, 2081, "Korean"],
    [4028, 4035, "TraditionalChinese"],
  ];

// The day each version opened, from each region's own notices. Every maintenance ended within that day in UTC.
export const RELEASED: Readonly<
  Record<string, readonly (readonly [version: string, day: string])[]>
> = {
  Global: [
    ["7.0", "2024-06-28"],
    ["7.01", "2024-07-16"],
    ["7.05", "2024-07-30"],
    ["7.1", "2024-11-12"],
    ["7.2", "2025-03-25"],
    ["7.3", "2025-08-05"],
    ["7.4", "2025-12-16"],
    ["7.5", "2026-04-28"],
  ],
  Chinese: [
    ["7.0", "2024-09-27"],
    ["7.1", "2025-02-18"],
    ["7.2", "2025-06-24"],
    ["7.3", "2025-09-16"],
    ["7.4", "2025-12-16"],
    ["7.5", "2026-04-28"],
  ],
  Korean: [
    ["7.0", "2024-12-03"],
    ["7.1", "2025-03-18"],
    ["7.2", "2025-07-15"],
    ["7.3", "2025-10-28"],
    ["7.4", "2026-02-03"],
    ["7.5", "2026-04-28"],
  ],
  TraditionalChinese: [
    ["7.0", "2025-11-27"],
    ["7.1", "2026-04-21"],
    ["7.2", "2026-07-28"],
    ["7.3", "2026-11-17"],
  ],
};

// The first day a newer version than the last one above may be out; from then on the page asks instead of guessing.
// 8.0 opens on 2027-02-19 (Global early access), and no region gets it earlier. Traditional Chinese 7.4 has no date
// yet: 7.35 comes on 2027-01-05, and its earlier versions followed at least five weeks after such a patch.
export const KNOWN_UNTIL: Readonly<Record<string, string>> = {
  Global: "2027-02-19",
  Chinese: "2027-02-19",
  Korean: "2027-02-19",
  TraditionalChinese: "2027-02-01",
};

export const regionOfWorld = (id: number) =>
  WORLDS.find(([from, to]) => id >= from && id <= to)?.[2];

const DAY = 86_400_000;

// The game a log is from: the region most of its players' home worlds belong to (one id per player), and the version
// that region had for all of the time from startMs to endMs. undefined when either is not certain: no known world, no
// majority, a release day within that time, or a time outside the dates above.
export function guessGame(
  worlds: Iterable<number>,
  startMs: number,
  endMs: number,
): Game | undefined {
  const counts = new Map<string, number>();
  let known = 0;
  for (const id of worlds) {
    const region = regionOfWorld(id);
    if (region === undefined) continue;
    known++;
    counts.set(region, (counts.get(region) ?? 0) + 1);
  }
  const region = [...counts].find(([, n]) => n * 2 > known)?.[0];
  if (region === undefined) return undefined;
  const dates = RELEASED[region] ?? [];
  const at = dates.findLastIndex(([, day]) => Date.parse(day) + DAY <= startMs);
  const version = dates[at]?.[0];
  const until = dates[at + 1]?.[1] ?? KNOWN_UNTIL[region];
  return version !== undefined &&
    until !== undefined &&
    endMs < Date.parse(until)
    ? Object.freeze({ region, version })
    : undefined;
}

// The game a file's report is shown for: what the player picked, else the guess, else the plugin's region setting
// without a version. A saved guess this page has no such version for is ignored.
export function gameOf(
  file: Game &
    Readonly<{
      header: Pick<LogHeader, "region"> | undefined;
      guess?: Game | undefined;
    }>,
): Game & Readonly<{ guessed: boolean }> {
  const { guess, version } = file;
  if (
    !version &&
    !file.region &&
    RELEASES[guess?.region ?? ""]?.some(([v]) => v === guess?.version)
  )
    return { ...(guess as Game), guessed: true };
  const region = file.region || file.header?.region || "";
  return { region, version, guessed: false };
}
