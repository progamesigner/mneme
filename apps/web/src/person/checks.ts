import type { CooldownUse } from "../cooldowns";
import type { Finding, Goal, Severity } from "../jobs/finding";
import { goalState } from "../jobs/view";
import type { PersonalAnalysis } from "../personal";
import { burstAligned } from "../team";

// The stretch a time button selects; atMs is the moment it names when that is a point, not the stretch.
export type Occurrence = Readonly<{
  fromMs: number;
  toMs: number;
  atMs?: number;
}>;

// One card of the job checks: one kind of problem, with every time it happened.
export type JobCheck = Readonly<{
  kind: "burst" | "idle" | "job" | "combo" | "cooldown";
  // The job rule's i18n key for kind "job"; the page's own text for the others.
  key: string;
  severity: Severity;
  // The goal with the same key: the card's value and target.
  goal: Goal | undefined;
  // The job findings with the same key, most severe first.
  findings: readonly Finding[];
  estimated: boolean;
  // Checked on synthetic cases only, not yet against real logs.
  unverified: boolean;
  // The log lacks what the check needs: the card says so and gives no advice.
  missing: boolean;
  occurrences: readonly Occurrence[];
  // For kind idle, the total idle time; for burst, the windows hit and counted.
  idleMs?: number;
  burst?: Readonly<{ hit: number; total: number }>;
  cooldown?: CooldownUse;
}>;

// A goal that was met, or one only recorded (tincture), shown folded under the cards.
export type PassedCheck = Readonly<{
  goal: Goal;
  observed: boolean;
  unverified: boolean;
}>;

const RANK: Readonly<Record<Severity, number>> = {
  major: 0,
  medium: 1,
  minor: 2,
};
const KIND = { burst: 0, idle: 1, job: 2, combo: 3, cooldown: 4 } as const;
// A combo mistake is shown with the casts before it.
const COMBO_BEFORE_MS = 10000;
const COMBO_AFTER_MS = 2500;

const span = (f: Finding): Occurrence => ({ fromMs: f.fromMs, toMs: f.toMs });

// The person page's job checks, from the personal analysis: missed party burst windows, GCD gaps, the job rules
// (a goal and its findings share a key and make one card) and the longest-held damage cooldown. Unmet goals and
// findings become cards, most severe first; met goals and recorded-only ones are listed as passed.
export function jobChecks(a: PersonalAnalysis): {
  todo: readonly JobCheck[];
  passed: readonly PassedCheck[];
} {
  const verified = new Set(a.jobVerified);
  const todo: JobCheck[] = [];
  const passed: PassedCheck[] = [];
  const burst = burstAligned(a.burst);
  if (burst.hit < burst.total) {
    const missed = (a.burst?.statuses ?? [])
      .flatMap((s) => s.missed)
      .sort((x, y) => x.fromMs - y.fromMs || x.toMs - y.toMs);
    todo.push({
      kind: "burst",
      key: "check.burst",
      severity: "major",
      goal: undefined,
      findings: [],
      estimated: false,
      unverified: false,
      missing: false,
      // A window missed by several burst statuses is one place to look at, so it is listed once.
      occurrences: missed
        .filter(
          (m, i) =>
            i === 0 ||
            m.fromMs !== missed[i - 1]?.fromMs ||
            m.toMs !== missed[i - 1]?.toMs,
        )
        .map((m) => ({ fromMs: m.fromMs, toMs: m.toMs })),
      burst,
    });
  }
  const gaps = a.idle?.gaps ?? [];
  if (a.idle && gaps.length > 0)
    todo.push({
      kind: "idle",
      key: "check.idle",
      severity: "medium",
      goal: undefined,
      findings: [],
      estimated: false,
      unverified: false,
      missing: false,
      occurrences: gaps.map((g) => ({
        fromMs: g.offsetMs,
        toMs: g.offsetMs + g.idleMs,
      })),
      idleMs: a.idle.idleMs,
    });
  const goals = new Map((a.job?.goals ?? []).map((g) => [g.key, g]));
  const byKey = new Map<string, Finding[]>();
  for (const f of a.job?.findings ?? [])
    byKey.set(f.key, [...(byKey.get(f.key) ?? []), f]);
  for (const key of new Set([...goals.keys(), ...byKey.keys()])) {
    const goal = goals.get(key);
    const findings = byKey.get(key) ?? [];
    const state = goal && goalState(goal);
    if (findings.length === 0 && goal && state !== "unmet") {
      passed.push({
        goal,
        observed: state === "observed",
        unverified: !verified.has(key),
      });
      continue;
    }
    todo.push({
      kind: "job",
      key,
      severity: findings.reduce<Severity>(
        (s, f) => (RANK[f.severity] < RANK[s] ? f.severity : s),
        findings[0]?.severity ?? "medium",
      ),
      goal,
      findings,
      estimated:
        goal?.confidence === "estimated" ||
        findings.some((f) => f.confidence === "estimated"),
      unverified: !verified.has(key),
      missing:
        goal?.confidence === "missing" ||
        (findings.length > 0 &&
          findings.every((f) => f.confidence === "missing")),
      occurrences: findings.filter((f) => f.confidence !== "missing").map(span),
    });
  }
  if (a.combos?.length)
    todo.push({
      kind: "combo",
      key: "check.combo",
      severity: "medium",
      goal: undefined,
      findings: [],
      estimated: false,
      unverified: false,
      missing: false,
      occurrences: a.combos.map((c) => ({
        fromMs: Math.max(0, c.at - COMBO_BEFORE_MS),
        toMs: c.at + COMBO_AFTER_MS,
        atMs: c.at,
      })),
    });
  const held = a.advice.find((x) => x.kind === "cooldown");
  if (held)
    todo.push({
      kind: "cooldown",
      key: "check.cooldown",
      severity: "minor",
      goal: undefined,
      findings: [],
      // Early use or a level-synced pull make the cooldown's ready time a guess.
      estimated: (held.cooldown?.early ?? 0) > 0 || !held.cooldown?.levelCap,
      unverified: false,
      missing: false,
      occurrences: [{ fromMs: held.fromMs, toMs: held.toMs }],
      ...(held.cooldown ? { cooldown: held.cooldown } : {}),
    });
  todo.sort(
    (x, y) =>
      RANK[x.severity] - RANK[y.severity] || KIND[x.kind] - KIND[y.kind],
  );
  return { todo, passed };
}
