import type { LogHeader } from "@review/source-act";
import { PATCHES, type Patch } from "./patch";

// Combinations checked end to end against real logs with independent scripts.
// Add a row only with samples and passing checks; the rest is supported (below) or unverified.
export const VERIFIED = Object.freeze([
  Object.freeze({
    region: "TraditionalChinese",
    version: "7.3",
    plugin: "3.0.3.7",
    samples: 3,
  }),
]);

// Regions and game versions without real logs, whose player skill data was compared value by value with the tables the
// page uses. Add a row only after that comparison; docs/support.md says how.
export const SUPPORTED: readonly Readonly<{
  region: string;
  versions: readonly Patch[];
}>[] = Object.freeze([
  { region: "Global", versions: PATCHES },
  { region: "Chinese", versions: PATCHES },
  { region: "Korean", versions: PATCHES },
]);

// verified: matched against real logs; supported: the game data was compared, but no real log was;
// unverified: neither, or not known.
export type SupportLevel = "verified" | "supported" | "unverified";
export type Support = Readonly<{
  level: SupportLevel;
  // The region and game version the check used: the manual correction, else the log's plugin setting.
  region: string | undefined;
  version: string | undefined;
  // Why the file is not verified or supported, in order; empty otherwise.
  missing: readonly ("plugin" | "region" | "version" | "combination")[];
}>;

// How far a file's region, game version and plugin version were checked. The log has no game version, so that waits
// until the user fills one in; the manual region wins over the plugin's region setting. A verified version read by
// another plugin version is only supported: the skill data holds, the log's lines were not checked.
export function supportOf(
  header: Pick<LogHeader, "plugin" | "region"> | undefined,
  manualRegion: string,
  manualVersion: string,
): Support {
  const region = manualRegion || header?.region;
  const version = manualVersion.trim() || undefined;
  const missing: Support["missing"][number][] = [];
  if (!header?.plugin) missing.push("plugin");
  if (!region) missing.push("region");
  if (!version) missing.push("version");
  let level: SupportLevel = "unverified";
  if (missing.length === 0) {
    const same = VERIFIED.filter(
      (v) => v.region === region && v.version === version,
    );
    if (same.some((v) => v.plugin === header?.plugin)) level = "verified";
    else if (
      same.length > 0 ||
      SUPPORTED.some(
        (s) => s.region === region && s.versions.some((v) => v === version),
      )
    )
      level = "supported";
    else missing.push("combination");
  }
  return Object.freeze({
    level,
    region,
    version,
    missing: Object.freeze(missing),
  });
}

// Game versions the file table offers for a region: the verified and supported ones; anything else is "other" and
// stays unverified.
export const versionsOf = (region: string): readonly string[] => [
  ...new Set([
    ...VERIFIED.filter((v) => v.region === region).map((v) => v.version),
    ...SUPPORTED.filter((s) => s.region === region).flatMap((s) => s.versions),
  ]),
];
export const OTHER_VERSION = "other";
