import type { ActionKind } from "@review/source-act";
import { unmitigated } from "./raidwides";
import type { Report, ReportRow, SkillRow, WindowReport } from "./report";

// Game versions whose player skills the page has data for. The log does not say which one it is from, so the player
// does, after the file is read: a report holds 7.3 values, and the page applies a later version to what it shows.
// A version covers its small patches (7.5 is 7.5 to 7.58), which changed no existing job's recast or charges.
export const PATCHES = ["7.3", "7.4", "7.5"] as const;
export type Patch = (typeof PATCHES)[number];

// The version a player picked; undefined for none and for one without data here, which are shown by 7.3 rules.
export const patchOf = (version: string): Patch | undefined =>
  PATCHES.find((p) => p === version.trim());

export const since = (patch: Patch | undefined, from: Patch) =>
  PATCHES.indexOf(patch ?? "7.3") >= PATCHES.indexOf(from);

type Timing = Readonly<{
  kind: ActionKind;
  recastMs: number;
  charges: number;
  gcdMs: number;
}>;
const gcd = (recastMs: number, gcdMs = recastMs, charges = 0): Timing => ({
  kind: "gcd",
  recastMs,
  charges,
  gcdMs,
});
const ability = (recastMs: number): Timing => ({
  kind: "ogcd",
  recastMs,
  charges: 0,
  gcdMs: 0,
});
// Every player skill whose recast, charges or type differs from 7.3, at any level: XIVAPI Action sheets 7.3 to 7.58,
// the same in the Chinese and Korean clients, and xivanalysis's 7.4 layer (commit 9ff56fb).
const SINCE_7_4: ReadonlyMap<number, Timing> = new Map([
  [16146, gcd(30000, 2500, 2)], // Gnashing Fang: 2 charges
  [16164, ability(60000)], // Bloodfest: was 120 s
  [7521, ability(110000)], // Manafication: was 120 s below level 78
  // Enchanted Riposte, Zwerchhau and Redoublement at range under Manafication, new in 7.4.
  [45960, gcd(1500)],
  [45961, gcd(1500)],
  [45962, gcd(2200)],
]);

// Plenary Indulgence's Confession reduces damage taken since 7.4.
const CONFESSION = 1219;
// Collective Unconscious on its caster stopped reducing damage in 7.4; the party's status (849) still does.
const COLLECTIVE_CASTER = 848;

const skillAt = (k: SkillRow): SkillRow => {
  const timing = k.pet ? undefined : SINCE_7_4.get(k.actionId);
  return timing
    ? Object.freeze({ ...k, ...timing, group: undefined, levelCap: true })
    : k;
};

// Whether a time falls in one of an effect's spans, which are in time order.
function within(
  spans: readonly (readonly [number, number])[] | undefined,
  at: number,
) {
  let low = 0;
  let high = spans?.length ?? 0;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((spans?.[middle]?.[0] ?? 0) <= at) low = middle + 1;
    else high = middle;
  }
  return at < (spans?.[low - 1]?.[1] ?? 0) && low > 0;
}

function raidwidesAt(window: WindowReport): WindowReport["raidwides"] {
  const confessed = new Map(
    window.rows.flatMap((row) => {
      const e = row.effects.find((x) => x.effectId === CONFESSION);
      return e ? [[row.player, e] as const] : [];
    }),
  );
  return window.raidwides.map((r) => {
    const gained = new Set(
      (r.targets ?? []).flatMap((t) =>
        within(confessed.get(t.player)?.spans, r.offsetMs) ? [t.player] : [],
      ),
    );
    const lost = r.coverage.some((c) => c.id === COLLECTIVE_CASTER);
    if (gained.size === 0 && !lost) return r;
    const kept = r.coverage.filter((c) => c.id !== COLLECTIVE_CASTER);
    const name = [...confessed.values()][0]?.name ?? "";
    const coverage = gained.size
      ? [
          ...kept,
          { id: CONFESSION, name, kind: "t" as const, count: gained.size },
        ]
      : kept;
    return Object.freeze({
      ...r,
      coverage: Object.freeze(coverage),
      unmitigated: unmitigated(coverage, r.hit),
      ...(r.targets && {
        targets: Object.freeze(
          r.targets.map((t) =>
            Object.freeze({
              ...t,
              mitigation: Object.freeze(
                [
                  ...t.mitigation.filter((id) => id !== COLLECTIVE_CASTER),
                  ...(gained.has(t.player) ? [CONFESSION] : []),
                ].sort((a, b) => a - b),
              ),
            }),
          ),
        ),
      }),
    });
  });
}

const rowAt = (row: ReportRow): ReportRow =>
  Object.freeze({ ...row, skills: Object.freeze(row.skills.map(skillAt)) });

const shown = new WeakMap<Report, Map<Patch, Report>>();

// The report as the page shows it for the version its player picked. The stored and shared report stays as read.
export function reportAt(report: Report, version: string): Report {
  const patch = patchOf(version);
  if (!since(patch, "7.4") || patch === undefined) return report;
  const known = shown.get(report) ?? new Map<Patch, Report>();
  shown.set(report, known);
  const found = known.get(patch);
  if (found) return found;
  const made = Object.freeze({
    ...report,
    windows: Object.freeze(
      report.windows.map((w) =>
        Object.freeze({
          ...w,
          patch,
          rows: Object.freeze(w.rows.map(rowAt)),
          raidwides: Object.freeze(raidwidesAt(w)),
        }),
      ),
    ),
  });
  known.set(patch, made);
  return made;
}
