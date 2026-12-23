import { jobAbbreviations } from "@review/source-act";
import { ICON_ROWS, ICON_VERSION } from "./icon-data";
import { MITIGATION_ICON_ROWS } from "./mitigation-icon-data";

// Game icons are linked from XIVAPI's asset endpoint at the game version icon-data.ts was made from, not bundled
// (Square Enix art, and XIVAPI encourages linking). The service worker caches each one on first use.
const rows = (text: string) =>
  new Map(
    text
      .trim()
      .split("\n")
      .map((line) => line.split(" ").map(Number) as [number, number]),
  );
const actionIcons = rows(ICON_ROWS);
const mitigationActions = rows(MITIGATION_ICON_ROWS);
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
// A mitigation status shows the icon of the player action that gives it (mitigation-icon-data.ts).
export const mitigationIcon = (statusId: number) => {
  const action = mitigationActions.get(statusId);
  return action === undefined ? undefined : actionIcon(action);
};
export const jobIcon = (abbreviation: string) => {
  const icon = jobIcons.get(abbreviation);
  return icon === undefined ? undefined : url(icon);
};
