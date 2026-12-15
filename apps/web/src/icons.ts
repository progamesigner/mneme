import { jobAbbreviations } from "@review/source-act";
import { ICON_ROWS, ICON_VERSION } from "./icon-data";

// Game icons are linked from XIVAPI's asset endpoint at the game version icon-data.ts was made from, not bundled
// (Square Enix art; see third-party/xivapi/README.md). The service worker caches each one on first use.
const actionIcons = new Map(
  ICON_ROWS.trim()
    .split("\n")
    .map((line) => line.split(" ").map(Number) as [number, number]),
);
// Framed job icons are numbered 62100 + job code in the game data.
const jobIcons = new Map(
  Object.entries(jobAbbreviations).map(([code, abbr]) => [
    abbr,
    62100 + Number(code),
  ]),
);
const url = (icon: number) => {
  const dir = String(Math.floor(icon / 1000) * 1000).padStart(6, "0");
  return `https://v2.xivapi.com/api/asset?path=ui/icon/${dir}/${String(icon).padStart(6, "0")}.tex&format=webp&version=${ICON_VERSION}`;
};

export const actionIcon = (actionId: number) => {
  const icon = actionIcons.get(actionId);
  return icon === undefined ? undefined : url(icon);
};
export const jobIcon = (abbreviation: string) => {
  const icon = jobIcons.get(abbreviation);
  return icon === undefined ? undefined : url(icon);
};
