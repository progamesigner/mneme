import type { LogHeader } from "@review/source-act";
import { KNOWN_UNTIL, RELEASED, RELEASES, WORLDS } from "./patch-data";

// A region (REGIONS in entry.ts) and one of its versions, as the game picker names them.
export type Game = Readonly<{ region: string; version: string }>;

export { KNOWN_UNTIL, RELEASED };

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
