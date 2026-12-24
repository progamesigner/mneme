import { once } from "../../memo";
import { spansOf } from "../../own";
import type { HealReport, ReportRow, WindowReport } from "../../report";
import type { Finding, Goal, JobInput, JobModule, JobRules } from "../finding";
import { activeAt, fromLevel, NONE, round1, rule, sum } from "../kit";
import {
  type Category,
  HEALERS,
  IGNORED_HEALS,
  MISSING,
  type Shields,
} from "./overheal-data";

// Core has a 65% effective-healing target (35% overheal), with no suggestion severity tiers.
const TARGET = 35;
const REST: Category = { key: "uncategorized", ids: [], checklist: true };
const UNKNOWN = "shields";

const rowsOf = once(
  (window: WindowReport) =>
    new Map((window.rows ?? []).map((r) => [r.player, r] as const)),
);
// Span endpoints cannot resolve same-stamp order; shield classification remains an estimate.
const carries = (
  row: ReportRow | undefined,
  statuses: readonly number[],
  t: number,
) =>
  row !== undefined &&
  statuses.some((id) =>
    spansOf(row.effects, id).some(([a, b]) => a < t && t <= b),
  );

// The category of a cast that gives a shield; UNKNOWN when a target has no statuses in the log.
function shieldCategory(
  i: JobInput,
  s: Shields,
  at: number,
  targets: readonly number[],
) {
  const rows = rowsOf(i.window);
  const { plain, carried } = s;
  if (
    plain &&
    carries(rows.get(i.row.player), [plain.status], at) !== !!plain.without
  )
    return "gcd";
  if (targets.some((t) => !rows.has(t))) return UNKNOWN;
  return s.category(targets.map((t) => carries(rows.get(t), carried, at)));
}

// The player's direct heals while they could act, by category.
function categorized(i: JobInput) {
  const {
    categories = [],
    shields,
    ignored,
  } = HEALERS[i.row.abbreviation] ?? {};
  const byId = new Map(
    categories.flatMap((c) => c.ids.map((id) => [id, c.key] as const)),
  );
  const heals = i.row.heals ?? [];
  // Heals of one shield cast share their stamp.
  const castKey = (h: HealReport) => `${h.actionId} ${h.offsetMs}`;
  const targets = new Map<string, number[]>();
  for (const h of heals)
    if (!h.pet && shields?.ids.includes(h.actionId))
      targets.set(castKey(h), [...(targets.get(castKey(h)) ?? []), h.target]);
  const casts = new Map(
    [...targets].map(([key, list]) => {
      const at = Number(key.split(" ")[1]);
      return [key, shields && shieldCategory(i, shields, at, list)] as const;
    }),
  );
  const groups = new Map<string, HealReport[]>();
  for (const h of heals) {
    if (
      IGNORED_HEALS.includes(h.actionId) ||
      ignored?.includes(h.actionId) ||
      !activeAt(i, h.offsetMs)
    )
      continue;
    const key =
      (h.pet ? undefined : casts.get(castKey(h))) ??
      byId.get(h.actionId) ??
      REST.key;
    const group = groups.get(key);
    if (group) group.push(h);
    else groups.set(key, [h]);
  }
  return groups;
}

// The overheal share of some heals, from those whose target's HP the log has.
function shareOf(heals: readonly HealReport[]) {
  const known = heals.filter((h) => h.hpKnown);
  const healing = sum(known, (h) => h.amount);
  const overheal = sum(known, (h) => h.overheal);
  return {
    healing,
    overheal,
    percent: healing > 0 ? (100 * overheal) / healing : 0,
    confidence:
      known.length === heals.length
        ? ("estimated" as const)
        : ("missing" as const),
  };
}

export const healingOverheal: JobModule = fromLevel(
  100,
  (i) => {
    const job = i.row.abbreviation;
    const healer = HEALERS[job];
    if (!healer) return NONE;
    const of = (key: string) =>
      rule(
        job,
        `common.overheal.${key}`,
        `${job.toLowerCase()}/modules/Overheal.tsx`,
        "estimated",
      );
    const groups = categorized(i);
    const shields = groups.get(UNKNOWN) ?? [];
    groups.delete(UNKNOWN);
    const goals: Goal[] = [];
    const findings: Finding[] = [];
    const checklist: HealReport[] = [];
    const add = (key: string, data: readonly HealReport[], judged = true) => {
      const share = shareOf(data);
      const actual = judged ? share.percent : round1(share.percent);
      goals.push(
        of(key).limit(actual, judged ? TARGET : actual, {
          unit: "percent",
          confidence: share.confidence,
        }),
      );
      return share;
    };
    for (const { key, checklist: judged = false } of [
      ...healer.categories,
      REST,
    ]) {
      const data = groups.get(key);
      if (!data) continue;
      const { percent, healing, overheal, confidence } = add(key, data, judged);
      if (!judged) continue;
      checklist.push(...data);
      if (confidence === "missing" || percent <= TARGET) continue;
      // Overheal does not prove a lost cast or damage opportunity, so the impact is 0.
      findings.push(
        ...of(key).moments(
          "medium",
          data.filter((h) => h.overheal > 0).map((h) => h.offsetMs),
          { percent: round1(percent), target: TARGET, healing, overheal },
          { impact: 0 },
        ),
      );
    }
    if (checklist.length) add("overall", checklist);
    const unread = (key: keyof typeof MISSING, data: readonly HealReport[]) => {
      const evidence = data.map((h) => h.offsetMs).sort((a, b) => a - b);
      findings.push(
        of(key).finding(
          "minor",
          [evidence[0] ?? 0, evidence.at(-1) ?? i.durationMs],
          0,
          { reason: MISSING[key] },
          { evidence, confidence: "missing" },
        ),
      );
    };
    const hp = [...groups.values()].flat().filter((h) => !h.hpKnown);
    if (hp.length) unread("hp", hp);
    if (shields.length) unread("shields", shields);
    // ACT 24 combines HoTs on a target, so their healer and individual type cannot be recovered.
    if (i.window.hot > 0) unread("periodic", []);
    return { goals, findings };
  },
  true,
);

export const overheal: JobRules = {
  modules: [healingOverheal],
  verified:
    "aetherflow shieldOverwrite shieldFresh fairy overall periodic addersgall other uncategorized gcd abilities afflatus bell"
      .split(" ")
      .map((k) => `common.overheal.${k}`),
};
