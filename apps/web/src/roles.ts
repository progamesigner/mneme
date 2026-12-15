// Party role of a job abbreviation, for the colored frame around its icon; classes count as their jobs.
export type Role = "tank" | "healer" | "dps";
const TANKS = new Set(["GLA", "PLD", "MRD", "WAR", "DRK", "GNB"]);
const HEALERS = new Set(["CNJ", "WHM", "SCH", "AST", "SGE"]);

export const roleOf = (abbreviation: string): Role =>
  TANKS.has(abbreviation)
    ? "tank"
    : HEALERS.has(abbreviation)
      ? "healer"
      : "dps";
