import type { Goal } from "./finding";

const ID_PARAMS = new Set(["action", "actionId"]);
const round1 = (x: number) => Math.round(x * 10) / 10;

// Finding params as messages show them: action ids as skill names, *Ms as seconds, numbers with one decimal at most.
export function messageParams(
  params: Readonly<Record<string, string | number>>,
  skillName: (id: number) => string,
): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(params).map(([k, v]) => [
      k,
      typeof v !== "number"
        ? v
        : ID_PARAMS.has(k)
          ? skillName(v)
          : k.endsWith("Ms")
            ? round1(v / 1000)
            : round1(v),
    ]),
  );
}

// Tincture goals only record use (target = actual by design); the others are met or not.
export function goalState(goal: Goal): "met" | "unmet" | "observed" {
  if (goal.key.endsWith(".tincture")) return "observed";
  const ok = goal.higherIsBetter
    ? goal.actual >= goal.target
    : goal.actual <= goal.target;
  return ok ? "met" : "unmet";
}
