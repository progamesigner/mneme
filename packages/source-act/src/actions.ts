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
  // Whether recastMs and charges come from xivanalysis.
  levelCap: boolean;
}>;

const BASE_GCD_MS = 2500;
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
        cap !== undefined && (cap.cooldown > 0 || cap.charges > 0);
      table.set(
        Number(id),
        Object.freeze({
          kind: gcd ? "gcd" : "ogcd",
          recastMs: levelCap ? cap.cooldown || base : base,
          charges: levelCap ? cap.charges : Number(charges),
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
