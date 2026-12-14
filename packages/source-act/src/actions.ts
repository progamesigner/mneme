import { ACTION_ROWS } from "./action-data";
import { COOLDOWN_ROWS } from "./cooldown-data";

// gcd: on the global cooldown; ogcd: an ability; other: not in the table (auto attack, sprint, items, limit breaks).
export type ActionKind = "gcd" | "ogcd" | "other";
export type ActionInfo = Readonly<{
  // From XIVAPI (cooldown group 58).
  kind: "gcd" | "ogcd";
  // The action's own cooldown at the level cap (xivanalysis), else XIVAPI's base recast; for a plain GCD
  // that is the GCD length.
  recastMs: number;
  // Charges at the level cap (xivanalysis), else XIVAPI MaxCharges; 0 or 1 means a single use per recast.
  charges: number;
  // How long a GCD blocks the next one: xivanalysis gcdRecast, else min(XIVAPI recast, 2.5 s); 0 for abilities.
  gcdMs: number;
  // Actions with the same group share charges (xivanalysis cooldownGroup); undefined if not shared.
  group: string | undefined;
  // Whether recastMs and charges are level-cap values: xivanalysis's, or XIVAPI's where they are newer.
  levelCap: boolean;
}>;

const BASE_GCD_MS = 2500;
// Where xivanalysis's level-cap values are older than the game data: XIVAPI's recast and charges win. Each one
// had uses the xivanalysis values could not allow in the three TC 7.3 logs (docs/architecture.md).
const XIVAPI_WINS = new Set([
  7430, // Thin Air: 60 s, 2 charges
  3573, // Ley Lines: 2 charges
  3606, // Lightspeed: 2 charges
  37017, // Astral Draw: 55 s
  37018, // Umbral Draw: 55 s
  34683, // Subtractive Palette: 1 s; the 20 s is not a cooldown (Palette Gauge)
]);
// [actions shortened, casts that shorten them, ms per cast]. Sources: game tooltips (XIVAPI ActionTransient and
// TraitTransient, version a6763f1ad063eb10) and xivanalysis's WAR Infuriate and MCH oGCDCharges modules.
const REDUCTIONS: readonly [number[], number[], number][] = [
  [[36979, 36980], [36978], 15000], // Blazing Shot: Double Check and Checkmate
  [[2874, 2890], [7410], 15000], // Heat Blast: Gauss Round and Ricochet
  [[52], [3549, 3550, 16463, 16465], 5000], // Infuriate: Fell Cleave, Decimate (trait 157), Inner Chaos, Chaotic Cyclone
  [[36926], [3624], 5000], // Shadowstride: Unmend (trait 422)
];

// The own casts that shorten actionId's cooldown, and by how much each.
export function recastReductions(
  actionId: number,
): readonly Readonly<{ actionIds: readonly number[]; ms: number }>[] {
  return REDUCTIONS.filter(([targets]) => targets.includes(actionId)).map(
    ([, actionIds, ms]) => ({ actionIds, ms }),
  );
}
let table: Map<number, ActionInfo> | undefined;

function rows(text: string) {
  return text
    .split("\n")
    .map((line) => line.split(" "))
    .filter((cells) => cells.length > 3);
}

export function actionInfo(actionId: number): ActionInfo | undefined {
  if (table === undefined) {
    const capped = new Map(
      rows(COOLDOWN_ROWS).map(([id, cooldown, charges, gcd, group]) => [
        Number(id),
        {
          cooldown: Number(cooldown),
          charges: Number(charges),
          gcd: Number(gcd),
          group: group === "-" ? undefined : group,
        },
      ]),
    );
    table = new Map();
    for (const [id, kind, recast, charges] of rows(ACTION_ROWS)) {
      const base = Number(recast) * 100;
      const cap = capped.get(Number(id));
      const gcd = kind === "g";
      // Cooldown and charges come together from xivanalysis when it gives either, else both from XIVAPI.
      const levelCap =
        XIVAPI_WINS.has(Number(id)) ||
        (cap !== undefined && (cap.cooldown > 0 || cap.charges > 0));
      const fromCap = levelCap && cap && !XIVAPI_WINS.has(Number(id));
      table.set(
        Number(id),
        Object.freeze({
          kind: gcd ? "gcd" : "ogcd",
          recastMs: fromCap ? cap.cooldown || base : base,
          charges: fromCap ? cap.charges : Number(charges),
          gcdMs: gcd ? cap?.gcd || Math.min(base, BASE_GCD_MS) : 0,
          group: cap?.group,
          levelCap,
        }),
      );
    }
  }
  return table.get(actionId);
}

export function actionKind(actionId: number): ActionKind {
  return actionInfo(actionId)?.kind ?? "other";
}
