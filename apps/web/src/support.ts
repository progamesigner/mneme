import type { LogHeader } from "@review/source-act";

// Combinations checked end to end against real logs with the independent scripts in private/ (docs/support.md).
// Add a row only with samples and passing checks; anything else is shown as unverified.
export const VERIFIED = Object.freeze([
  Object.freeze({
    region: "TraditionalChinese",
    version: "7.3",
    plugin: "3.0.3.7",
    samples: 3,
  }),
]);

export type Support = Readonly<{
  verified: boolean;
  // The region and game version the check used: the manual correction, else the log's plugin setting.
  region: string | undefined;
  version: string | undefined;
  // Why the file is not verified, in order; empty when verified.
  missing: readonly ("plugin" | "region" | "version" | "combination")[];
}>;

// Whether a file's plugin version, region and game version match a verified row. The log has no game version, so a
// file is verified only after the user fills one in; the manual region wins over the plugin's region setting.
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
  if (
    missing.length === 0 &&
    !VERIFIED.some(
      (v) =>
        v.plugin === header?.plugin &&
        v.region === region &&
        v.version === version,
    )
  )
    missing.push("combination");
  return Object.freeze({
    verified: missing.length === 0,
    region,
    version,
    missing: Object.freeze(missing),
  });
}

// Game versions offered in the file table: the verified ones; anything else is "other" and stays unverified.
export const VERSIONS = Object.freeze([
  ...new Set(VERIFIED.map((v) => v.version)),
]);
export const OTHER_VERSION = "other";
