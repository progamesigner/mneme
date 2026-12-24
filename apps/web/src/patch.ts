import {
  CYCLES_FROM,
  JOB_FROM,
  PATCHES,
  type Patch,
  RELEASES,
  SKILL_CHANGES,
  type Versioned,
} from "./patch-data";
import { unmitigated } from "./raidwides";
import type { Report, ReportRow, SkillRow, WindowReport } from "./report";
import { duringOrdered } from "./spans";

export { PATCHES, type Patch, RELEASES };

// The rules for a region's version; undefined for one without data here, which is shown by 7.3 rules. Without a
// region (a shared report) the version is a rule version already.
export const rulesFor = (
  region: string,
  version: string,
): Patch | undefined => {
  const picked = version.trim();
  return region
    ? RELEASES[region]?.find(([v]) => v === picked)?.[1]
    : PATCHES.find((p) => p === picked);
};

export const since = (patch: Patch | undefined, from: Patch) =>
  PATCHES.indexOf(patch ?? "7.3") >= PATCHES.indexOf(from);

// The first row that has the key and holds in the version.
export const atPatch = <K, V>(
  rows: readonly Versioned<K, V>[],
  key: K,
  patch: Patch | undefined,
) =>
  rows.find(
    (r) =>
      r.key === key &&
      (!r.from || since(patch, r.from)) &&
      (!r.before || !since(patch, r.before)),
  )?.value;

export const jobKnown = (job: string, patch: Patch | undefined) =>
  since(patch, JOB_FROM[job] ?? "7.0");
export const cyclesKnown = (patch: Patch | undefined) =>
  since(patch, CYCLES_FROM);
// The version a job's checks (Black Mage: all of them) start from.
export const checksFrom = (job: string): Patch =>
  job === "BLM" ? CYCLES_FROM : (JOB_FROM[job] ?? "7.0");

// Plenary Indulgence's Confession reduces damage taken since 7.4.
const CONFESSION = 1219;
// Collective Unconscious on its caster stopped reducing damage in 7.4; the party's status (849) still does.
const COLLECTIVE_CASTER = 848;

// What a skill's timing in a version changes about 7.3's.
export const timingAt = (
  actionId: number,
  patch: Patch | undefined,
  level: number,
) => {
  const change = atPatch(SKILL_CHANGES, actionId, patch);
  return typeof change === "function" ? change(level) : change;
};

const skillAt = (k: SkillRow, patch: Patch, level: number): SkillRow => {
  const timing = k.pet ? undefined : timingAt(k.actionId, patch, level);
  return timing
    ? Object.freeze({
        ...k,
        ...timing,
        ...(since(patch, "7.4") && { group: undefined, levelCap: true }),
      })
    : k;
};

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
        duringOrdered(confessed.get(t.player)?.spans ?? [], r.offsetMs)
          ? [t.player]
          : [],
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

const rowAt = (row: ReportRow, patch: Patch): ReportRow =>
  Object.freeze({
    ...row,
    skills: Object.freeze(
      row.skills.map((k) => skillAt(k, patch, row.level ?? 100)),
    ),
  });

const shown = new WeakMap<Report, Map<Patch, Report>>();

// The report as the page shows it for the version its player picked. The stored and shared report stays as read.
export function reportAt(report: Report, version: string, region = ""): Report {
  const patch = rulesFor(region, version);
  if (patch === undefined || patch === "7.3") return report;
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
          rows: Object.freeze(w.rows.map((r) => rowAt(r, patch))),
          raidwides: since(patch, "7.4")
            ? Object.freeze(raidwidesAt(w))
            : w.raidwides,
        }),
      ),
    ),
  });
  known.set(patch, made);
  return made;
}
