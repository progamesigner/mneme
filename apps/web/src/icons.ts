import { jobAbbreviations } from "@review/source-act";
import { ICON_ROWS } from "./icon-data";

// Game icons under public/icons (scripts/gen-icons.mjs): one file per icon id, cached by the service worker on use.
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
const url = (icon: number) => `${import.meta.env.BASE_URL}icons/${icon}.webp`;

export const actionIcon = (actionId: number) => {
  const icon = actionIcons.get(actionId);
  return icon === undefined ? undefined : url(icon);
};
export const jobIcon = (abbreviation: string) => {
  const icon = jobIcons.get(abbreviation);
  return icon === undefined ? undefined : url(icon);
};
