import { roleOf } from "./roles";

const ROLE_ORDER = { tank: 0, healer: 1, dps: 2 } as const;

// Display numbers 1..n for one fight's members over all its pulls: tanks, healers, then damage, each by job and then
// player id, so the same party gets the same numbers on every pull whatever order the rows come in.
export function memberNumbers(
  pulls: readonly (readonly { player: number; abbreviation: string }[])[],
): ReadonlyMap<number, number> {
  const jobs = new Map<number, string>();
  for (const rows of pulls)
    for (const r of rows)
      if (!jobs.has(r.player)) jobs.set(r.player, r.abbreviation);
  const order = [...jobs].sort(
    ([a, x], [b, y]) =>
      ROLE_ORDER[roleOf(x)] - ROLE_ORDER[roleOf(y)] ||
      x.localeCompare(y) ||
      a - b,
  );
  return new Map(order.map(([player], i) => [player, i + 1]));
}
