import { expect, test } from "vitest";
import { type ActorId, summarize } from "./index";

const events = Object.freeze(
  [0, 500, 1000].map((timeMs, i) =>
    Object.freeze({ actor: (i + 1) as ActorId, timeMs, amount: 30 }),
  ),
);
test("adjacent windows count a boundary hit once and keep a common denominator", () => {
  const first = summarize(events, 0, 1000).unwrapOrElse(() => {
    throw Error();
  });
  const next = summarize(events, 1000, 3000).unwrapOrElse(() => {
    throw Error();
  });
  expect(first.damage + next.damage).toBe(90);
  expect(first.rows.reduce((n, row) => n + row.dps, 0)).toBe(first.dps);
  expect(next.dps).toBe(15);
  expect(Object.isFrozen(first.rows)).toBe(true);
  expect(first.rows.every(Object.isFrozen)).toBe(true);
});
test("invalid data cannot produce a plausible zero", () => {
  expect(summarize([], 0, 0).isErr).toBe(true);
  expect(
    summarize([{ actor: 1 as ActorId, timeMs: 0, amount: NaN }], 0, 10).isErr,
  ).toBe(true);
  expect(summarize([], 0, 10).isOk).toBe(true);
});
test("an inclusive end counts the end millisecond and keeps the end-start denominator", () => {
  const inclusive = summarize(events, 0, 1000, true).unwrapOrElse(() => {
    throw Error();
  });
  expect(inclusive.damage).toBe(90);
  expect(inclusive.dps).toBe(90);
});
