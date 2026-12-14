import { ACTION_ROWS } from "./action-data";

// gcd: on the global cooldown; ogcd: an ability; other: not in the table (auto attack, sprint, items, limit breaks).
export type ActionKind = "gcd" | "ogcd" | "other";
export type ActionInfo = Readonly<{
  kind: "gcd" | "ogcd";
  // Base recast: the GCD length for a plain GCD, otherwise the action's own cooldown.
  recastMs: number;
  // MaxCharges; 0 or 1 means a single use per recast.
  charges: number;
}>;

let table: Map<number, ActionInfo> | undefined;

export function actionInfo(actionId: number): ActionInfo | undefined {
  if (table === undefined) {
    table = new Map();
    for (const line of ACTION_ROWS.split("\n")) {
      const [id, kind, recast, charges] = line.split(" ");
      if (charges === undefined) continue;
      table.set(
        Number(id),
        Object.freeze({
          kind: kind === "g" ? "gcd" : "ogcd",
          recastMs: Number(recast) * 100,
          charges: Number(charges),
        }),
      );
    }
  }
  return table.get(actionId);
}

export function actionKind(actionId: number): ActionKind {
  return actionInfo(actionId)?.kind ?? "other";
}
