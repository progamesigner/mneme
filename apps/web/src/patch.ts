import type { ActionKind } from "@review/source-act";
import { unmitigated } from "./raidwides";
import type { Report, ReportRow, SkillRow, WindowReport } from "./report";

// Rule versions: the Global patches that changed player skills. The log does not say which one it is from, so the
// player does, after the file is read: a report holds 7.3 values, and the page applies another version to what it
// shows. A version covers the small patches after it (7.5 is 7.5 to 7.58), which changed no existing job's recast.
export const PATCHES = [
  "7.0",
  "7.01",
  "7.05",
  "7.1",
  "7.2",
  "7.3",
  "7.4",
  "7.5",
] as const;
export type Patch = (typeof PATCHES)[number];

// Each region's own versions and the rule version whose skill data they hold, matched table by table: a region that
// starts late ships a version number with the job changes of a later Global patch.
export const RELEASES: Readonly<
  Record<string, readonly (readonly [version: string, rules: Patch])[]>
> = {
  Global: PATCHES.map((p) => [p, p] as const),
  Chinese: [
    ["7.0", "7.05"],
    ["7.1", "7.1"],
    ["7.2", "7.2"],
    ["7.3", "7.3"],
    ["7.4", "7.4"],
    ["7.5", "7.5"],
  ],
  Korean: [
    ["7.0", "7.05"],
    ["7.1", "7.1"],
    ["7.2", "7.2"],
    ["7.3", "7.3"],
    ["7.4", "7.4"],
    ["7.5", "7.5"],
  ],
  TraditionalChinese: [
    ["7.0", "7.2"],
    ["7.1", "7.2"],
    ["7.2", "7.3"],
    ["7.3", "7.3"],
  ],
};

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

// Jobs whose rules here start later than 7.0, after xivanalysis's own supported range: Monk's Fury, Samurai's
// Tsubame-gaeshi and Viper's combo worked differently before.
const JOB_FROM: Readonly<Record<string, Patch>> = {
  MNK: "7.01",
  SAM: "7.05",
  VPR: "7.05",
};
export const jobKnown = (job: string, patch: Patch | undefined) =>
  since(patch, JOB_FROM[job] ?? "7.0");
// Until 7.2 Astral Fire and Umbral Ice ran out after 15 s, so the Black Mage cycle checks do not hold.
const CYCLES_FROM: Patch = "7.2";
export const cyclesKnown = (patch: Patch | undefined) =>
  since(patch, CYCLES_FROM);
// The version a job's checks (Black Mage: all of them) start from.
export const checksFrom = (job: string): Patch =>
  job === "BLM" ? CYCLES_FROM : (JOB_FROM[job] ?? "7.0");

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
// Every player skill whose recast, charges or type changed in 7.4, at any level: XIVAPI Action sheets 7.3 to 7.58,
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

// Skills that worked differently before 7.3: the version that changed them, then what they had until then at a level
// (Global Action, Trait and tooltip sheets 7.0 to 7.3).
const charged = (recastMs: number) => ({ recastMs, charges: 0 });
const BEFORE: ReadonlyMap<
  number,
  readonly [Patch, (level: number) => Partial<Timing>]
> = new Map([
  [24394, ["7.3", () => ({ recastMs: 15000 })]], // Enshroud: 5 s since
  [3573, ["7.1", () => charged(120000)]], // Ley Lines: 2 charges since
  [7492, ["7.1", () => ({ recastMs: 10000 })]], // Hissatsu: Gyoten: 5 s since
  // Lightspeed: 2 charges and 60 s since (90 s below level 68).
  [3606, ["7.01", (level: number) => charged(level < 68 ? 120000 : 90000)]],
  [37017, ["7.01", () => ({ recastMs: 60000 })]], // Astral Draw: 55 s since
  [37018, ["7.01", () => ({ recastMs: 60000 })]], // Umbral Draw: 55 s since
]);

// Plenary Indulgence's Confession reduces damage taken since 7.4.
const CONFESSION = 1219;
// Collective Unconscious on its caster stopped reducing damage in 7.4; the party's status (849) still does.
const COLLECTIVE_CASTER = 848;

// A skill's recast and charges before 7.3 when they differed from the given ones, which are 7.3's.
export function timingBefore<
  T extends { recastMs?: number | undefined; charges?: number | undefined },
>(actionId: number, timing: T, patch: Patch | undefined, level: number): T {
  const [until, old] = BEFORE.get(actionId) ?? [];
  return until && old && !since(patch, until)
    ? { ...timing, ...old(level) }
    : timing;
}

const skillAt = (k: SkillRow, patch: Patch, level: number): SkillRow => {
  if (k.pet) return k;
  if (since(patch, "7.4")) {
    const timing = SINCE_7_4.get(k.actionId);
    return timing
      ? Object.freeze({ ...k, ...timing, group: undefined, levelCap: true })
      : k;
  }
  const old = timingBefore(k.actionId, k, patch, level);
  return old === k ? k : Object.freeze(old);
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
