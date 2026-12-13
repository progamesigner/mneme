import { type ActorId, summarize } from "@review/combat";

const events = [
  [32000, 28000, 20000, 12000],
  [24000, 32000, 18000, 14000],
].flatMap((amounts, second) =>
  amounts.map((amount, i) => ({
    timeMs: second * 1000,
    actor: (i + 1) as ActorId,
    amount,
  })),
);
export function sample(endMs: 1000 | 2000) {
  return summarize(events, 0, endMs).map((report) =>
    Object.freeze({
      ...report,
      rows: Object.freeze(
        report.rows.map((row) =>
          Object.freeze({ ...row, share: row.damage / report.damage }),
        ),
      ),
    }),
  );
}
