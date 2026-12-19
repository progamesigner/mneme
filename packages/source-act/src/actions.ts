import { ACTION_ROWS, PVP_ACTION_IDS } from "./action-data";
import { COOLDOWN_ROWS } from "./cooldown-data";
import { TRAIT_ROWS } from "./trait-data";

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
  // Whether recastMs and charges hold at the player's level: traits (game data), xivanalysis's level-cap values,
  // or XIVAPI's where they are newer; false for a bare XIVAPI base value.
  levelCap: boolean;
}>;

const BASE_GCD_MS = 2500;
const MAX_LEVEL = 100;
// Where xivanalysis's level-cap values are older than the game data: XIVAPI's recast and charges win. Each one
// had uses the xivanalysis values could not allow in the three TC 7.3 logs; the rest
// (Ley Lines, Lightspeed, Draw) are right once xivanalysis's patch layers are applied.
const XIVAPI_WINS = new Set([
  7430, // Thin Air: 60 s, 2 charges
  34683, // Subtractive Palette: 1 s; the 20 s is not a cooldown (Palette Gauge)
]);
// [actions shortened, casts that shorten them, ms per cast]. Sources: game tooltips (XIVAPI ActionTransient and
// TraitTransient, version a6763f1ad063eb10) and xivanalysis's WAR Infuriate and MCH oGCDCharges modules.
// The last number is the level of the trait that grants the reduction (0: the casting action's own effect).
const REDUCTIONS: readonly [number[], number[], number, number][] = [
  [[36979, 36980], [36978], 15000, 0], // Blazing Shot: Double Check and Checkmate
  [[2874, 2890], [7410], 15000, 0], // Heat Blast: Gauss Round and Ricochet
  [[52], [3549, 3550, 16463, 16465], 5000, 66], // Infuriate: Fell Cleave, Decimate (trait 157), Inner Chaos, Chaotic Cyclone
  [[36926], [3624], 5000, 84], // Shadowstride: Unmend (trait 422)
];

// The own casts that shorten actionId's cooldown at the player's level, and by how much each.
export function recastReductions(
  actionId: number,
  level = MAX_LEVEL,
): readonly Readonly<{ actionIds: readonly number[]; ms: number }>[] {
  return REDUCTIONS.filter(
    ([targets, , , from]) => targets.includes(actionId) && from <= level,
  ).map(([, actionIds, ms]) => ({ actionIds, ms }));
}
let table: Map<number, ActionInfo> | undefined;
// XIVAPI base recast and charges, and the trait steps [level, recast ms or 0, charges or 0] per action.
const base = new Map<number, readonly [number, number]>();
let traits: Map<number, (readonly [number, number, number])[]> | undefined;
const atLevel = new Map<string, ActionInfo>();

function rows(text: string) {
  return text
    .split("\n")
    .map((line) => line.split(" "))
    .filter((cells) => cells.length > 3);
}

let pvp: ReadonlySet<number> | undefined;
// Whether the game data marks the action IsPvP (usable only in PvP).
export function isPvpAction(actionId: number): boolean {
  pvp ??= new Set(PVP_ACTION_IDS.trim().split(" ").map(Number));
  return pvp.has(actionId);
}

// The action at a player level (the level cap when not given). For an action a trait changes, recast and charges
// are XIVAPI's base values with the traits learned by that level applied; xivanalysis lacks some (Enhanced Aurora).
export function actionInfo(
  actionId: number,
  level = MAX_LEVEL,
): ActionInfo | undefined {
  const info = capInfo(actionId);
  if (traits === undefined) {
    traits = new Map();
    for (const [id = 0, from = 0, recast = 0, charges = 0] of rows(
      TRAIT_ROWS,
    ).map((r) => r.map(Number)))
      traits.set(id, [...(traits.get(id) ?? []), [from, recast, charges]]);
  }
  const steps = traits.get(actionId);
  if (info === undefined || steps === undefined) return info;
  const key = `${actionId} ${Math.min(level, MAX_LEVEL)}`;
  let found = atLevel.get(key);
  if (found === undefined) {
    const [recast, charges] = base.get(actionId) ?? [
      info.recastMs,
      info.charges,
    ];
    const known = steps.filter(([from]) => from <= level);
    found = Object.freeze({
      ...info,
      recastMs: known.findLast(([, r]) => r > 0)?.[1] ?? recast,
      charges: known.findLast(([, , c]) => c > 0)?.[2] ?? charges,
      levelCap: true,
    });
    atLevel.set(key, found);
  }
  return found;
}

function capInfo(actionId: number): ActionInfo | undefined {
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
      const baseMs = Number(recast) * 100;
      base.set(Number(id), [baseMs, Number(charges)]);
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
          recastMs: fromCap ? cap.cooldown || baseMs : baseMs,
          charges: fromCap ? cap.charges : Number(charges),
          gcdMs: gcd ? cap?.gcd || Math.min(baseMs, BASE_GCD_MS) : 0,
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
