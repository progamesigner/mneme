import type { Finding } from "./finding";
import {
  activeAll,
  activeAt,
  castsOf,
  diedIn,
  fromLevel,
  has,
  jobRules,
  rulesOf,
  statusSpans,
} from "./kit";

const THIN_AIR = { status: 1217, durationMs: 12000 };
// Freecure also removes Cure II's cost, so this cast cannot establish a Thin Air saving.
const FREECURE = { status: 155, spell: 135 };
// Nominal 7.3 costs from xivanalysis ACTIONS/WHM; savings are a model, not measured MP changes.
const MP_COSTS: Readonly<Record<number, readonly number[]>> = {
  0: [16531, 16534, 16535, 37009],
  400: [
    119, 120, 121, 127, 132, 137, 139, 3568, 3572, 7431, 16532, 16533, 25859,
    25860,
  ],
  600: [128],
  900: [124],
  1000: [133, 135, 37010],
  1500: [131],
  2400: [125],
};
const costs = new Map(
  Object.entries(MP_COSTS).flatMap(([mp, ids]) =>
    ids.map((id) => [id, Number(mp)] as const),
  ),
);
const WORTH_MP = 900;

const r = rulesOf("WHM");
const use = r("thinAir", "Thinair.tsx", "estimated");
const unknown = r("thinAirMissing", "Thinair.tsx", "missing");

// Thin Air discounts the next paid spell; the source's red/green MP display becomes a review point.
export const thinAir = fromLevel(
  100,
  (i) => {
    const paid = castsOf(i).filter((c) => c.gcd && costs.get(c.id) !== 0);
    const findings: Finding[] = [];
    let checked = 0;
    let good = 0;
    for (const span of statusSpans(i, THIN_AIR.status)) {
      const [from, to] = span;
      if (from < 0 || to > i.durationMs) continue;
      const cast = paid.find((c) => from <= c.at && c.at <= to);
      if (cast?.id === FREECURE.spell && has(i, FREECURE.status, cast.at))
        continue;
      // Without a cast it counts as lost only when it ran out while the player could act all along.
      const lost =
        to < i.durationMs &&
        to - from >= THIN_AIR.durationMs &&
        activeAt(i, to) &&
        activeAll(i, from, to) &&
        !diedIn(i, from, to + 2500);
      if (cast ? !activeAt(i, cast.at) : !lost) continue;
      const savedMp = cast ? costs.get(cast.id) : 0;
      const actionId = cast?.id ?? 0;
      if (savedMp === undefined) {
        findings.push(
          unknown.finding(
            "minor",
            span,
            0,
            { actionId, missing: "mpCost" },
            { evidence: [cast?.at ?? to] },
          ),
        );
        continue;
      }
      checked++;
      if (savedMp >= WORTH_MP) good++;
      else
        findings.push(
          use.finding(
            "minor",
            span,
            1,
            { savedMp, target: WORTH_MP, actionId },
            { evidence: cast ? [cast.at] : [] },
          ),
        );
    }
    return { goals: checked ? [use.percent(good, checked)] : [], findings };
  },
  true,
);

export const WHM = jobRules("WHM", [[thinAir]], "thinAir");
