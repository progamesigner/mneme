import type { HealReport } from "../../report";
import type { Finding, Goal, JobInput, JobModule, JobRules } from "../finding";

type Category = Readonly<{
  key: string;
  ids: readonly number[];
  checklist?: boolean;
}>;
// xivanalysis 7.3 Overheal overrides; only direct action heals can be attributed in ACT.
const CATEGORIES: Readonly<Record<string, readonly Category[]>> = {
  WHM: [
    { key: "gcd", ids: [120, 135, 124, 133, 37010, 131], checklist: true },
    { key: "abilities", ids: [3570], checklist: true },
    { key: "afflatus", ids: [16534, 16531] },
    { key: "hot", ids: [3569] },
    { key: "bell", ids: [25863, 25864, 28509] },
    { key: "other", ids: [3571, 140] },
  ],
  AST: [
    { key: "gcd", ids: [3594, 3595, 3600, 3601, 37030], checklist: true },
    { key: "abilities", ids: [3614], checklist: true },
    { key: "neutral", ids: [] },
    { key: "cards", ids: [7445] },
    { key: "delayed", ids: [7440, 7441, 16558] },
    { key: "other", ids: [16556, 16553] },
  ],
  SCH: [
    { key: "gcd", ids: [190], checklist: true },
    { key: "aetherflow", ids: [189, 3583], checklist: true },
    { key: "shieldOverwrite", ids: [], checklist: true },
    { key: "shieldFresh", ids: [186, 37013, 37016, 185] },
    { key: "fairy", ids: [16544, 16547, 16548] },
  ],
  SGE: [
    { key: "gcd", ids: [24284, 24286], checklist: true },
    { key: "abilities", ids: [24301], checklist: true },
    { key: "shieldOverwrite", ids: [], checklist: true },
    { key: "shieldFresh", ids: [24291, 24292, 37034] },
    { key: "addersgall", ids: [24296, 24299, 24303] },
    { key: "other", ids: [24310, 27524] },
  ],
};
const SHIELDS = [297, 2607, 2609];
const EMPTY = { goals: [], findings: [] };
const percent = (over: number, amount: number) =>
  amount > 0 ? (100 * over) / amount : 0;
const r1 = (n: number) => Math.round(n * 10) / 10;

// Span endpoints cannot resolve same-stamp order; shield classification remains an estimate.
function hasStatus(
  input: JobInput,
  player: number,
  status: readonly number[],
  t: number,
) {
  const row = input.window.rows?.find((r) => r.player === player);
  return (
    row?.effects.some(
      (e) =>
        status.includes(e.effectId) &&
        e.spans.some(([a, b]) => a < t && t <= b),
    ) ?? false
  );
}
function bucket(
  input: JobInput,
  h: HealReport,
  categories: readonly Category[],
): string {
  const job = input.row.abbreviation;
  if (!h.pet) {
    const shield =
      job === "AST"
        ? [3595, 3601, 37030]
        : (categories.find((c) => c.key === "shieldFresh")?.ids ?? []);
    if (shield.includes(h.actionId)) {
      if (
        job === "SCH" &&
        hasStatus(input, input.row.player, [792], h.offsetMs)
      )
        return "gcd";
      if (
        job === "AST" &&
        !hasStatus(input, input.row.player, [1892], h.offsetMs)
      )
        return "gcd";
      const cast = (input.row.heals ?? []).filter(
        (x) => x.actionId === h.actionId && x.offsetMs === h.offsetMs && !x.pet,
      );
      if (
        cast.some((x) => !input.window.rows?.some((r) => r.player === x.target))
      )
        return "shields";
      if (job === "AST")
        return cast.some((x) => !hasStatus(input, x.target, [1921], x.offsetMs))
          ? "neutral"
          : "gcd";
      return cast.some((x) => hasStatus(input, x.target, SHIELDS, x.offsetMs))
        ? "shieldOverwrite"
        : "shieldFresh";
    }
  }
  return (
    categories.find((c) => c.ids.includes(h.actionId))?.key ?? "uncategorized"
  );
}

export const healingOverheal: JobModule = (input) => {
  const job = input.row.abbreviation;
  const categories = CATEGORIES[job];
  if (!categories || (input.row.level ?? 0) < 100 || input.activeMs <= 0)
    return EMPTY;
  const source = `${job.toLowerCase()}/modules/Overheal.tsx`;
  const groups = new Map<string, HealReport[]>();
  const missing = (
    key: string,
    data: readonly HealReport[],
    reason: string,
  ): Finding => ({
    job,
    key: `common.overheal.${key}`,
    severity: "minor",
    confidence: "missing",
    fromMs: data.length ? Math.min(...data.map((h) => h.offsetMs)) : 0,
    toMs: data.length
      ? Math.max(...data.map((h) => h.offsetMs))
      : input.durationMs,
    evidence: data.map((h) => h.offsetMs).sort((a, b) => a - b),
    impact: 0,
    params: { reason },
    source,
  });
  const findings: Finding[] = [];
  const unknown: HealReport[] = [];
  for (const h of input.row.heals ?? []) {
    if (
      h.actionId === 1302 ||
      (job === "SCH" && [802, 167, 25867].includes(h.actionId))
    )
      continue;
    if (!input.active.some(([a, b]) => a <= h.offsetMs && h.offsetMs < b))
      continue;
    const key = bucket(input, h, categories);
    if (key === "shields") {
      unknown.push(h);
      continue;
    }
    const list = groups.get(key) ?? [];
    list.push(h);
    groups.set(key, list);
  }
  const goals: Goal[] = [];
  const checklist: HealReport[] = [];
  // Core has a 65% effective-healing target (35% overheal), with no suggestion severity tiers.
  for (const category of [
    ...categories,
    { key: "uncategorized", ids: [], checklist: true },
  ]) {
    const data = groups.get(category.key);
    if (!data?.length) continue;
    const known = data.filter((h) => h.hpKnown);
    const amount = known.reduce((s, h) => s + h.amount, 0);
    const over = known.reduce((s, h) => s + h.overheal, 0);
    const actual = percent(over, amount);
    const complete = data.length === known.length;
    if (category.checklist) checklist.push(...data);
    goals.push({
      job,
      key: `common.overheal.${category.key}`,
      actual: category.checklist ? actual : r1(actual),
      target: category.checklist ? 35 : r1(actual),
      unit: "percent",
      higherIsBetter: false,
      confidence: complete ? "estimated" : "missing",
      source,
    });
    if (category.checklist && complete && actual > 35) {
      const evidence = data
        .filter((h) => h.overheal > 0)
        .map((h) => h.offsetMs);
      findings.push({
        job,
        key: `common.overheal.${category.key}`,
        severity: "medium",
        confidence: "estimated",
        fromMs: Math.min(...evidence),
        toMs: Math.max(...evidence),
        evidence,
        // Overheal does not prove a lost cast or damage opportunity.
        impact: 0,
        params: {
          percent: r1(actual),
          target: 35,
          healing: amount,
          overheal: over,
        },
        source,
      });
    }
  }
  if (checklist.length) {
    const known = checklist.filter((h) => h.hpKnown);
    goals.push({
      job,
      key: "common.overheal.overall",
      actual: percent(
        known.reduce((s, h) => s + h.overheal, 0),
        known.reduce((s, h) => s + h.amount, 0),
      ),
      target: 35,
      unit: "percent",
      higherIsBetter: false,
      confidence: known.length === checklist.length ? "estimated" : "missing",
      source,
    });
  }
  const hp = [...groups.values()].flat().filter((h) => !h.hpKnown);
  if (hp.length)
    findings.push(
      missing(
        "hp",
        hp,
        "治療目標的 HP 或最大 HP 不完整，無法估計這些治療的過量比例。",
      ),
    );
  if (unknown.length)
    findings.push(
      missing(
        "shields",
        unknown,
        "治療目標沒有狀態資料，無法區分新護盾與覆蓋既有護盾。",
      ),
    );
  // ACT 24 combines HoTs on a target, so their healer and individual type cannot be recovered.
  if (input.window.hot > 0)
    findings.push(
      missing(
        "periodic",
        [],
        "24 行合計目標身上所有 HoT，無法按施放者與類型計算持續治療、觸發治療的過量比例。",
      ),
    );
  return { goals, findings };
};

export const overheal: JobRules = {
  modules: [healingOverheal],
  verified: [
    "common.overheal.aetherflow",
    "common.overheal.shieldOverwrite",
    "common.overheal.shieldFresh",
    "common.overheal.fairy",
    "common.overheal.overall",
    "common.overheal.periodic",
    "common.overheal.addersgall",
    "common.overheal.other",
    "common.overheal.uncategorized",
    "common.overheal.gcd",
    "common.overheal.abilities",
    "common.overheal.afflatus",
    "common.overheal.bell",
  ],
};
