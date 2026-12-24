import { MIN_LEVEL } from "../level";
import { mergeSpans, outside } from "../spans";
import type { JobInput } from "./finding";
import { anyStatus, fromLevel, jobRules, rulesOf, type Span } from "./kit";
import { uptime } from "./rules";

// ACT has self Kardia (2604) and partner Kardion (2605), opposite to xivanalysis's comment.
const KARDIA = 2604;
const KARDION = 2605;
const partnerEvents = (i: JobInput) =>
  i.row.statusEvents.filter((e) => e.effectId === KARDION);

// Prepull target ids are unavailable; only observed partner removals establish targetless gaps.
function targetless(i: JobInput): readonly Span[] {
  const gaps: Span[] = [];
  let target: string | undefined;
  let absent: number | undefined;
  for (const e of partnerEvents(i)) {
    if (e.kind === "add") {
      if (absent !== undefined) gaps.push([absent, e.at]);
      absent = undefined;
      target = e.targetId;
    } else if (target === undefined || target === e.targetId) {
      absent ??= e.at;
      target = undefined;
    }
  }
  if (absent !== undefined) gaps.push([absent, i.durationMs]);
  return mergeSpans(gaps);
}

export const kardia = fromLevel(
  MIN_LEVEL,
  uptime(rulesOf("SGE")("kardia", "Kardia.tsx"), {
    up: (i) => {
      const gaps = targetless(i);
      return anyStatus(i, [KARDIA]).flatMap(([a, b]) => outside(a, b, gaps));
    },
    target: 100,
    evidence: (i, [from, to]) =>
      partnerEvents(i)
        .map((e) => e.at)
        .filter((at) => from <= at && at <= to),
  }),
  true,
);

export const SGE = jobRules("SGE", [[kardia, 70]], "kardia");
